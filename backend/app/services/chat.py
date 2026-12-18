"""Answering a chat question: cache lookup -> agent -> save both messages.

The api route already checked that the requested media belongs to the
conversation, so this module trusts the ids it gets.
"""

import hashlib
import json
import re
from datetime import datetime, timezone

import redis

from ..agents.graph import ask_media
from ..config import REDIS_URL
from ..database.connection import conversations, media

cache = redis.Redis.from_url(REDIS_URL, decode_responses=True)
CACHE_TTL_SECONDS = 300

HISTORY_TURNS = 8
MAX_STORED_MESSAGES = 80
TITLE_LENGTH = 72

# words that mean the question only makes sense with the chat history around it
FOLLOW_UP_WORDS = re.compile(
    r"\b(it|that|this|they|them|those|former|latter|next|before|after|same|again|other one)\b",
    re.IGNORECASE,
)


def _recent_history(conversation: dict) -> list[dict]:
    return [
        {"role": row["role"], "content": row["content"], "citations": row.get("citations", [])}
        for row in conversation.get("messages", [])[-HISTORY_TURNS:]
        if row.get("role") in {"user", "assistant"}
    ]


def _cache_key(workspace: str, question: str, history: list[dict], media_ids: list[str]) -> str:
    """Same question + same files (+ same history if it matters) -> same key.

    We mix in each file's updatedAt so a re-processed file never gets an old answer.
    History is only part of the key for follow-up style questions, that way a
    standalone question like "what does the sign say" hits the cache from any chat.
    """
    selected = list(media.find(
        {"workspace": workspace, "_id": {"$in": media_ids}},
        {"updatedAt": 1, "createdAt": 1},
    )) if media_ids else []
    media_versions = sorted(
        (row["_id"], str(row.get("updatedAt") or row.get("createdAt") or ""))
        for row in selected
    )
    history_part = history if FOLLOW_UP_WORDS.search(question) else []
    fingerprint = json.dumps([workspace, question, history_part, media_ids, media_versions], ensure_ascii=False)
    return "answer:" + hashlib.sha256(fingerprint.encode()).hexdigest()


def _read_cache(key: str) -> dict | None:
    # redis is just a speed up. if its down we simply skip it
    try:
        cached = cache.get(key)
    except redis.RedisError:
        return None
    return json.loads(cached) if cached else None


def _write_cache(key: str, result: dict) -> None:
    try:
        cache.setex(key, CACHE_TTL_SECONDS, json.dumps(result))
    except redis.RedisError:
        pass


def _save_turn(workspace: str, conversation: dict, conversation_id: str, question: str, result: dict) -> None:
    now = datetime.now(timezone.utc)
    fields = {"updatedAt": now}
    # first real question becomes the chat title
    if conversation.get("title") in (None, "", "New chat"):
        fields["title"] = question[:TITLE_LENGTH]

    conversations.update_one(
        {"_id": conversation_id, "workspace": workspace},
        {
            "$setOnInsert": {"createdAt": now, "mediaIds": conversation.get("mediaIds", [])},
            "$set": fields,
            "$push": {"messages": {
                "$each": [
                    {"role": "user", "content": question, "createdAt": now},
                    {"role": "assistant", "content": result["answer"], "citations": result["citations"], "createdAt": now},
                ],
                "$slice": -MAX_STORED_MESSAGES,
            }},
        },
        upsert=True,
    )


def answer_question(workspace: str, conversation_id: str, question: str, media_ids: list[str] | None = None) -> dict:
    conversation = conversations.find_one({"_id": conversation_id, "workspace": workspace}) or {}
    # None means "use every file attached to this chat"
    scoped_ids = list(conversation.get("mediaIds", [])) if media_ids is None else list(dict.fromkeys(media_ids))
    history = _recent_history(conversation)

    key = _cache_key(workspace, question, history, scoped_ids)
    result = _read_cache(key) or ask_media(workspace, question, history, scoped_ids)

    _save_turn(workspace, conversation, conversation_id, question, result)
    _write_cache(key, result)
    return result
