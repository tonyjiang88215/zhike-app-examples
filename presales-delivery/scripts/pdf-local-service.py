"""仅本地模拟验证：真实文档服务/SQLite UoW/隔离Chromium，身份与对象存储为替身。"""
import argparse
import asyncio
from contextlib import asynccontextmanager, suppress
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[3]
for path in [ROOT, ROOT / 'server', *ROOT.glob('server/packages/*/src'), *ROOT.glob('server/domains/*/src')]:
    sys.path.insert(0, str(path))

from fastapi import FastAPI
import uvicorn
from savior.document_tools.runner import DocumentRunner
from savior.domains.base.document_generation.creator import DocumentCreator
from savior.domains.base.document_generation.repository import DocumentPrincipal
from savior.domains.base.observability.http import ObservabilityMiddleware
from server.domains.base.tests.document_generation.test_apps import FixtureAuthority, public_app
from server.domains.base.tests.document_generation.test_service import CONTEXT, service as service_fixture

args = argparse.ArgumentParser()
args.add_argument('--port', type=int, default=8796)
args.add_argument('--browser', required=True)
options = args.parse_args()

authority = FixtureAuthority()
authority.subjects = {actor: DocumentPrincipal('tenant', 'presales-client', actor, 'presales-installation', 'presales-grant', 1)
                      for actor in ('sales', 'delivery')}
authority.scopes = {actor: frozenset({'documents.read', 'documents.create', 'documents.compose'}) for actor in authority.subjects}


@asynccontextmanager
async def lifespan(app):
    directory = Path(tempfile.mkdtemp(prefix='presales-pdf-'))
    context = service_fixture.__wrapped__(directory)
    documents = await anext(context)
    documents.authorization = authority
    def no_model():
        raise AssertionError('定稿PDF生成禁止调用模型')
    documents.creator = DocumentCreator(no_model, objects=None,
        runner=DocumentRunner(ROOT / 'front/packages/document-toolchain', browser_path=options.browser))
    public = public_app(documents, authority)
    app.router.routes.extend(public.router.routes)
    app.state.documents = documents
    seen = set()
    async def consume():
        while True:
            for request in list(documents.test_state.queue):
                job_id = request.payload['job_id']
                if job_id not in seen:
                    seen.add(job_id)
                    await documents.execute(context=CONTEXT, job_id=job_id)
            await asyncio.sleep(.1)
    task = asyncio.create_task(consume())
    print(f'本地文档服务 http://127.0.0.1:{options.port} · 真实隔离Chromium · 模拟身份/存储 · 零模型调用', flush=True)
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        with suppress(StopAsyncIteration):
            await anext(context)

app = FastAPI(lifespan=lifespan)
app.add_middleware(ObservabilityMiddleware)
@app.get('/health')
async def health():
    return {'mode': 'local-fixture', 'modelCalls': 0}

uvicorn.run(app, host='127.0.0.1', port=options.port, log_level='warning')
