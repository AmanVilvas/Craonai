"""FastAPI app: wires the routers together and handles a stopped database."""

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import ServerSelectionTimeoutError

from .api.routes.chat import router as chat_router
from .api.routes.health import router as health_router
from .api.routes.media import router as media_router
from .database.connection import ensure_indexes

MONGO_DOWN_MESSAGE = "MongoDB is not available. Start the database containers with Docker Compose."


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        ensure_indexes()
    except ServerSelectionTimeoutError:
        # still start the api, so it can tell the user that mongo is down
        pass
    yield


app = FastAPI(title="Media Assistant API", version="0.2.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(ServerSelectionTimeoutError)
async def mongo_unavailable(_request: Request, _exc: ServerSelectionTimeoutError) -> JSONResponse:
    # any route that touches mongo while its down ends up here, so routes
    # dont need their own try/except for it
    return JSONResponse(status_code=503, content={"detail": MONGO_DOWN_MESSAGE})


app.include_router(media_router)
app.include_router(chat_router)
app.include_router(health_router)
