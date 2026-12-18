"""Mongo client and the three collections the app uses.

media          -> one doc per uploaded file (status, kind, filename)
evidence       -> the text we pulled out of each file (descriptions, transcripts)
conversations  -> chats, with their messages and which files they can see
"""

from pymongo import ASCENDING, DESCENDING, TEXT, MongoClient

from ..config import MONGO_DB, MONGO_URL

# short timeout so a stopped database fails fast instead of hanging requests
client = MongoClient(MONGO_URL, serverSelectionTimeoutMS=2500)
db = client[MONGO_DB]

media = db.media
evidence = db.evidence
conversations = db.conversations


def ensure_indexes() -> None:
    media.create_index([("workspace", ASCENDING), ("createdAt", DESCENDING)])
    # the text index is what makes $text search in retrieval.py work
    evidence.create_index([("workspace", ASCENDING), ("text", TEXT)], name="workspace_evidence_text")
    evidence.create_index([("mediaId", ASCENDING)])
    conversations.create_index([("workspace", ASCENDING), ("updatedAt", DESCENDING)])
