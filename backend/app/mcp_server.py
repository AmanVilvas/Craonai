"""MCP server so other AI tools can use the media library.

Run it with:  python -m app.mcp_server   ->  http://127.0.0.1:8001/mcp
"""

from fastmcp import FastMCP

from .agents.graph import ask_media
from .database.connection import media
from .services.retrieval import search_evidence

mcp = FastMCP("Media Evidence")


@mcp.tool
def search_media_evidence(workspace: str, query: str, limit: int = 8, media_ids: list[str] | None = None) -> list[dict]:
    """Search uploaded-media evidence by text and return source IDs and timestamps."""
    rows = search_evidence(workspace, query, limit, media_ids)
    return [
        {
            "mediaId": row["mediaId"],
            "filename": row["filename"],
            "kind": row["kind"],
            "text": row["text"],
            "start": row.get("start"),
            "end": row.get("end"),
        }
        for row in rows
    ]


@mcp.tool
def ask_about_media(workspace: str, question: str, media_ids: list[str] | None = None) -> dict:
    """Ask a question about a workspace's uploaded media and return a grounded answer with citations."""
    return ask_media(workspace, question, media_ids=media_ids)


@mcp.tool
def list_media(workspace: str) -> list[dict]:
    """List media files available in a workspace and their processing state."""
    return [
        {"id": row["_id"], "filename": row["filename"], "kind": row["kind"], "status": row["status"]}
        for row in media.find({"workspace": workspace})
    ]


if __name__ == "__main__":
    mcp.run(transport="http", host="127.0.0.1", port=8001)
