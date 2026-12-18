from pymongo.errors import OperationFailure

from app.services.retrieval import STOP_WORDS, search_evidence


def test_stop_words_are_filtered():
    assert "what" in STOP_WORDS
    assert "volcano" not in STOP_WORDS


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *_args):
        return self

    def limit(self, limit):
        self.rows = self.rows[:limit]
        return self

    def __iter__(self):
        return iter(self.rows)


def test_retrieval_filters_mongo_query_to_selected_media(monkeypatch):
    from app.services import retrieval

    calls = []
    class FakeEvidence:
        def find(self, query, *_args):
            calls.append(query)
            return Cursor([{"mediaId": "allowed", "text": "market opening time"}])

    monkeypatch.setattr(retrieval, "evidence", FakeEvidence())
    rows = search_evidence("workspace", "market opening time", media_ids=["allowed"])
    assert rows[0]["mediaId"] == "allowed"
    assert calls[0]["mediaId"] == {"$in": ["allowed"]}


def test_retrieval_filter_survives_missing_text_index_fallback(monkeypatch):
    from app.services import retrieval

    calls = []
    class FakeEvidence:
        def find(self, query, *_args):
            calls.append(query)
            if "$text" in query:
                raise OperationFailure("text index missing")
            return Cursor([
                {"mediaId": "allowed", "text": "market opening time"},
                {"mediaId": "blocked", "text": "market opening time"},
            ])

    monkeypatch.setattr(retrieval, "evidence", FakeEvidence())
    rows = search_evidence("workspace", "market opening time", media_ids=["allowed"])
    assert calls[0]["mediaId"] == {"$in": ["allowed"]}
    assert calls[1]["mediaId"] == {"$in": ["allowed"]}
    assert rows[0]["mediaId"] == "allowed"


def test_empty_media_selection_returns_no_evidence(monkeypatch):
    from app.services import retrieval

    class NoQueries:
        def find(self, *_args):
            raise AssertionError("Mongo should not be queried for an empty selection")

    monkeypatch.setattr(retrieval, "evidence", NoQueries())
    assert search_evidence("workspace", "market opening time", media_ids=[]) == []
