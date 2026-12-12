#!/usr/bin/env python3
"""Serve the pinned Trakt MCP package privately for an elected Pi."""
import asyncio
import fcntl
import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import sys
import threading
import time

IDLE_SECONDS = 600  # Keep device-code authorization usable between calls.


def run(directory, idle_seconds):
    os.umask(0o077)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if directory.is_symlink() or directory.stat().st_uid != os.getuid() or directory.stat().st_mode & 0o077:
        raise RuntimeError('Trakt MCP state directory must be private')
    with (directory / 'worker.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return  # Another Intercom pool already started the account worker.

        stop = threading.Event()

        def watch_owner():
            try:
                while os.read(0, 4096):
                    pass
            finally:
                stop.set()

        threading.Thread(target=watch_owner, daemon=True).start()
        import uvicorn
        from server.main import mcp

        if stop.is_set():
            return
        mcp.settings.stateless_http = True
        mcp.settings.json_response = True
        app = mcp.streamable_http_app()
        token = secrets.token_urlsafe(32)
        authorization = ('Bearer ' + token).encode()
        busy = 0
        last_use = time.monotonic()
        endpoint = directory / 'endpoint.json'
        scratch = directory / f'.endpoint-{os.getpid()}.tmp'

        async def private_app(scope, receive, send):
            nonlocal busy, last_use
            if scope['type'] == 'lifespan':
                return await app(scope, receive, send)
            headers = dict(scope['headers'])
            # Explicitly deny browser origins; the sole client is native Pi.
            if b'origin' in headers or not hmac.compare_digest(headers.get(b'authorization', b''), authorization):
                await send({'type': 'http.response.start', 'status': 403, 'headers': []})
                return await send({'type': 'http.response.body'})
            if scope['method'] == 'GET' and scope['path'] == '/ready':
                await send({'type': 'http.response.start', 'status': 204, 'headers': []})
                return await send({'type': 'http.response.body'})
            call = scope['path'] == '/mcp' and scope['method'] == 'POST'
            if call:
                busy += 1
            try:
                await app(scope, receive, send)
            finally:
                if call:
                    last_use = time.monotonic()
                    busy -= 1

        async def serve(listener):
            server = uvicorn.Server(uvicorn.Config(private_app, access_log=False, log_level='warning',
                                                   timeout_graceful_shutdown=5, ws='none'))

            async def supervise():
                while not server.started and not server.should_exit and not stop.is_set():
                    await asyncio.sleep(0.02)
                if server.started and not stop.is_set():
                    scratch.write_text(json.dumps({'port': listener.getsockname()[1], 'token': token,
                                                   'pid': os.getpid()}))
                    scratch.replace(endpoint)
                while not stop.is_set() and (busy or time.monotonic() - last_use < idle_seconds):
                    await asyncio.sleep(0.2)
                server.should_exit = True

            control = asyncio.create_task(supervise())
            try:
                task = asyncio.create_task(server.serve(sockets=[listener]))
                done, _ = await asyncio.wait((task, control), return_when=asyncio.FIRST_COMPLETED)
                if control in done:
                    server.should_exit = True
                    await task
                    control.result()
                else:
                    task.result()
            finally:
                control.cancel()

        try:
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
                listener.bind(('127.0.0.1', 0))
                asyncio.run(serve(listener))
        finally:
            scratch.unlink(missing_ok=True)
            endpoint.unlink(missing_ok=True)


if __name__ == '__main__':
    run(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else IDLE_SECONDS)
