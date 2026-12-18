"""Conversation endpoints + the /api/ask endpoint.

A conversation has a list of mediaIds. Those are the only files the chat is
allowed to search, so one chat never leaks into another.
"""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from pymongo import ReturnDocument

from ...database.connection import conversations, media
from ...services.chat import answer_question

router = APIRouter(tags=["chat"])

DEFAULT_TITLE = "New chat"
TITLE_LENGTH = 72


def _parse_media_ids(raw_ids: object) -> list[str]:
    """Make sure we got a list of strings, and drop duplicates (order kept)."""
    if not isinstance(raw_ids, list) or any(not isinstance(item, str) for item in raw_ids):
        raise HTTPException(400, "mediaIds must be a list of media IDs")
    return list(dict.fromkeys(raw_ids))


def _media_ids_in_workspace(workspace: str, raw_ids: object) -> list[str]:
    media_ids = _parse_media_ids(raw_ids)
    if media_ids:
        found = media.count_documents({"workspace": workspace, "_id": {"$in": media_ids}})
        if found != len(media_ids):
            raise HTTPException(400, "Every selected file must belong to this workspace")
    return media_ids


def _required_workspace(payload: dict) -> str:
    workspace = str(payload.get("workspace", "")).strip()
    if not workspace:
        raise HTTPException(400, "workspace is required")
    return workspace


def _summary(document: dict) -> dict:
    return {
        "id": document["_id"],
        "title": document.get("title", DEFAULT_TITLE),
        "mediaIds": document.get("mediaIds", []),
        "createdAt": document.get("createdAt"),
        "updatedAt": document.get("updatedAt"),
    }


def _with_messages(document: dict) -> dict:
    return {**_summary(document), "messages": document.get("messages", [])}


@router.get("/api/conversations")
def list_conversations(workspace: str):
    rows = conversations.find({"workspace": workspace}).sort([("updatedAt", -1), ("createdAt", -1)])
    return {"conversations": [_summary(row) for row in rows]}


@router.post("/api/conversations")
def create_conversation(payload: dict):
    workspace = _required_workspace(payload)
    now = datetime.now(timezone.utc)
    document = {
        "_id": str(uuid.uuid4()),
        "workspace": workspace,
        "title": str(payload.get("title") or DEFAULT_TITLE)[:TITLE_LENGTH],
        "mediaIds": _media_ids_in_workspace(workspace, payload.get("mediaIds", [])),
        "messages": [],
        "createdAt": now,
        "updatedAt": now,
    }
    conversations.insert_one(document)
    return _with_messages(document)


@router.get("/api/conversations/{conversation_id}")
def get_conversation(conversation_id: str, workspace: str):
    document = conversations.find_one({"_id": conversation_id, "workspace": workspace})
    if document:
        return _with_messages(document)
    # unknown id -> act like an empty chat instead of a 404, the ui handles it fine
    return {"id": conversation_id, "title": DEFAULT_TITLE, "mediaIds": [], "messages": []}


@router.patch("/api/conversations/{conversation_id}")
def update_conversation(conversation_id: str, payload: dict):
    workspace = _required_workspace(payload)
    updates: dict = {"updatedAt": datetime.now(timezone.utc)}
    if "mediaIds" in payload:
        updates["mediaIds"] = _media_ids_in_workspace(workspace, payload["mediaIds"])
    if "title" in payload:
        updates["title"] = str(payload["title"])[:TITLE_LENGTH]

    document = conversations.find_one_and_update(
        {"_id": conversation_id, "workspace": workspace},
        {"$set": updates},
        return_document=ReturnDocument.AFTER,
    )
    if document is None:
        raise HTTPException(404, "Conversation not found")
    return _with_messages(document)


@router.post("/api/ask")
def ask(payload: dict):
    workspace = str(payload.get("workspace", ""))
    question = str(payload.get("question", "")).strip()
    conversation_id = str(payload.get("conversationId", ""))
    if not workspace or not question:
        raise HTTPException(400, "workspace and question are required")
    if not conversation_id:
        raise HTTPException(400, "conversationId is required")

    raw_ids = payload.get("mediaIds")
    media_ids = None if raw_ids is None else _parse_media_ids(raw_ids)

    # you can only ask about files that were added to this chat first
    conversation = conversations.find_one({"_id": conversation_id, "workspace": workspace}) or {}
    attached = set(conversation.get("mediaIds", []))
    if media_ids is not None and not set(media_ids).issubset(attached):
        raise HTTPException(400, "Selected media must be associated with this conversation first")

    try:
        return answer_question(workspace, conversation_id, question, media_ids)
    except RuntimeError as exc:
        # usually "AI_GATEWAY_API_KEY is missing"
        raise HTTPException(503, str(exc)) from exc
