import sys
from pathlib import Path


SERVICE_DIR = Path(__file__).resolve().parent
LOCAL_DEPS_DIR = SERVICE_DIR / ".deps"
if LOCAL_DEPS_DIR.exists():
    sys.path.insert(0, str(LOCAL_DEPS_DIR))

import uvicorn


if __name__ == "__main__":
    uvicorn.run("app:app", host="127.0.0.1", port=8000)
