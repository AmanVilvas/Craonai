"""Finding evidence rows that match a question.

First we try mongo's full text search (fast, ranked). If the text index
doesnt exist yet we fall back to a simple "count the matching words" scan.
"""

import re

from pymongo.errors import OperationFailure

from ..database.connection import evidence

# common question words that would match almost everything
STOP_WORDS = {
    "what", "when", "where", "which", "who", "does", "did", "the", "and", "are", "was", "were",
    "with", "from", "this", "that", "about", "tell", "show", "have", "has",
}


def _search_terms(query: str) -> list[str]:
    words = {word.lower() for word in re.findall(r"[\w'-]+", query)}
    return sorted(word for word in words if len(word) > 2 and word not in STOP_WORDS)


def _text_search(evidence_filter: dict, terms: list[str], limit: int) -> list[dict]:
    cursor = evidence.find(
        {**evidence_filter, "$text": {"$search": " ".join(terms)}},
        {"score": {"$meta": "textScore"}},
    )
    return list(cursor.sort([("score", {"$meta": "textScore"})]).limit(limit))


def _keyword_scan(evidence_filter: dict, terms: list[str], limit: int) -> list[dict]:
    ranked = []
    for doc in evidence.find(evidence_filter):
        text = doc.get("text", "").lower()
        score = sum(text.count(term) for term in terms)
        if score:
            doc["score"] = score
            ranked.append(doc)
    ranked.sort(key=lambda doc: doc["score"], reverse=True)
    return ranked[:limit]


def search_evidence(workspace: str, query: str, limit: int = 8, media_ids: list[str] | None = None) -> list[dict]:
    """Return the best matching evidence rows for a query.

    media_ids=None means "search the whole workspace", while an empty list
    means the user picked no files at all, so there is nothing to search.
    """
    terms = _search_terms(query)
    if not terms or media_ids == []:
        return []

    evidence_filter: dict = {"workspace": workspace}
    if media_ids is not None:
        evidence_filter["mediaId"] = {"$in": media_ids}

    try:
        return _text_search(evidence_filter, terms, limit)
    except OperationFailure:
        # happens when the text index wasnt created yet (eg mongo was down at startup)
        return _keyword_scan(evidence_filter, terms, limit)
