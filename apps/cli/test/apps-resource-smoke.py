"""Verify the shipped Works CLI against a disposable One server on Linux.

Requires the built Works CLI plus node, ever-one, git, zstd, initdb and pg_ctl on PATH.
Creates a fresh socket-only PostgreSQL cluster and uses test executors throughout.
"""
import http.cookiejar
import io
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tarfile
import tempfile
import time
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, urlsplit
from urllib.request import build_opener, HTTPCookieProcessor, ProxyHandler, Request


def wait_for(fn, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = fn()
        if value:
            return value
        time.sleep(0.2)
    raise RuntimeError("Timed out waiting for " + fn.__name__)


def exercise(directory, binary):
    root = Path(directory)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        bind = "127.0.0.1:" + str(sock.getsockname()[1])
    origin = "http://" + bind
    env = {k: os.environ[k] for k in ("PATH", "LD_LIBRARY_PATH") if k in os.environ}
    env.update(HOME=directory, TMPDIR=directory, USERPROFILE=directory,
               PATH=str(binary.parent) + os.pathsep + env["PATH"])

    def run(*cmd):
        return subprocess.run(cmd, cwd=root, env=env, stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=60, check=True)

    db = root / "pg"
    run("initdb", "-D", db, "-U", "onesmoke", "-A", "trust", "--locale=C",
        "--encoding=UTF8", "--no-sync")
    run("pg_ctl", "-D", db, "-o", f"-h '' -k {root} -F", "-l", root / "pg.log", "-w", "start")
    try:
        # Only a private Unix socket, never the default PG socket, and no TCP listener.
        plugins = {
            "mail": {"capture": True, "transport": "log"},
            "storage-fs": {"root": str(root / "storage")},
            "renderer-zero": {"enabled": False}, "integrations": {"enabled": False},
            "builder-fake": {"enabled": True}, "deploy-fake": {"enabled": True, "fake_builder": False, "delay_ms": 20},
            "registry-fake": {"enabled": True}, "payments-fake": {"enabled": True},
        }
        srv = {**env, "ONE_BIND": bind, "ONE_PUBLIC_URL": origin,
               "DATABASE_URL": "postgres://onesmoke@localhost/postgres?host=" + quote(directory, safe=""),
               "ONE_PLUGIN_CONFIG": json.dumps(plugins), "RUST_LOG": "error",
               "ONE_SEAL_KEYS": run(binary, "keygen").stdout.decode().strip()}
        with tempfile.TemporaryFile(dir=root) as log:
            server = subprocess.Popen([binary, "serve", "--with-worker"], cwd=root,
                                      stdin=subprocess.DEVNULL, env=srv, stdout=log, stderr=log)
            try:
                def listening():
                    if server.poll() is not None:
                        raise RuntimeError("One did not start")
                    try:
                        socket.create_connection(("127.0.0.1", int(bind.split(":")[1])), 1).close()
                        return True
                    except OSError:
                        return False
                wait_for(listening, 60)
                scenario(root, env, origin, binary)
            finally:
                server.terminate()
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait(timeout=5)
    finally:
        run("pg_ctl", "-D", db, "-m", "fast", "-w", "stop")


def scenario(root, env, origin, binary):
    cookies = http.cookiejar.CookieJar()
    browser = build_opener(ProxyHandler({}), HTTPCookieProcessor(cookies))

    def api(path, body=None, method=None):
        headers = {"Content-Type": "application/json"}
        for cookie in cookies:
            if cookie.name == "one_csrf":
                headers["x-one-csrf"] = cookie.value
        req = Request(origin + path, json.dumps(body).encode() if body is not None else None,
                      headers, method=method)
        try:
            with browser.open(req, timeout=10) as response:
                return json.loads(response.read() or "null")
        except HTTPError as exc:
            raise RuntimeError(f"Local {path} returned {exc.code}") from None

    email = "owner@example.test"
    api("/v1/auth/email", {"email": email})

    def test_mail():
        return api("/v1/mail/captured?to=" + email + "&limit=1")

    link = wait_for(test_mail)[0]["link"]
    api("/v1/auth/verify", {"token": parse_qs(urlsplit(link).query)["token"][0]})
    api("/v1/teams", {"name": "Link Test"})
    project = api("/v1/projects", {"name": "link-test", "kind": "app"})
    env.update(ONE_URL=origin, ONE_API_KEY=api("/v1/account/api-keys", {"name": "link CLI"})["key"])
    print("Loopback server, test mailbox, workspace and project ready.")
    target = api("/v1/compute/targets", {"kind": "fake", "name": "test-node"})
    api("/v1/registry/registries", {
        "name": "Test", "provider": "fake", "flavour": "generic",
        "endpoint": "registry.builds.test", "namespace": "demo", "default_push": True,
    })
    spec = {"source": {"kind": "none"}, "build": {"strategy": "static", "output_dir": "public"},
            "deploy": {"rollout": {"verify_seconds": 2}}}
    created = api("/v1/resources", {
        "project": project["slug"], "environment": "development", "kind": "app",
        "name": "paper", "spec": spec, "placement": {"target": target["id"]},
    })
    resource = created["id"]
    app = root / "paper"
    cli = Path(__file__).resolve().parents[1] / "dist/cli.js"
    repo = "https://github.com/acme/paper"

    def run(*cmd, cwd=root, expected=0):
        proc = subprocess.run(cmd, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                              capture_output=True, timeout=420, text=True)
        assert proc.returncode == expected, (Path(cmd[0]).name, proc.returncode, expected)
        return proc.stdout

    def works(*args, expected=0):
        return json.loads(run("node", cli, "apps", *args, "--json", expected=expected))

    assert works("new", "paper", "--starter", "static", "--public")["ok"]
    run("git", "init", "-q", "--template=", "-b", "main", cwd=app)
    link = json.loads(run(binary, "link", resource, "--json", cwd=app))
    assert link["state"] == "linked" and link["target"] == target["id"]
    run(binary, "app", "keygen", "--out", "publisher.der")
    run(binary, "app", "pack", "--dir", "paper", "--repository", repo, "--tag", "v1.0.0",
        "--key", "publisher.der", "--commit", "a" * 40)
    expected_files = {name: (app / name).read_bytes() for name in (
        ".works/works.yml", "public/index.html", "public/healthz",
    )}
    (app / "public/index.html").write_text("Local edit after signing")
    release = ["install", repo, "--via", "one", "--publisher-key", "publisher.pem",
               "--release-file", "ever-app-release.json"]
    install = [*release, "--resource", resource]
    plan = works(*install, "--dry-run")
    assert plan["status"] == "planned" and plan["target"] == target["id"]
    assert plan["resource"] == resource and plan["generation"] == created["generation"]
    assert works(*install, expected=3)["status"] == "approval_required"
    wrong = "sha256:" + ("f" if plan["planHash"][-1] != "f" else "0") * 64
    assert works(*install, "--approve-plan", wrong, expected=2)["status"] == "refused"
    uploads = f"/v1/sources/resources/{resource}/uploads"
    assert not api(uploads)["uploads"]
    print("Resource plan matched. Missing and incorrect approvals wrote nothing.")
    approved = [*install, "--approve-plan", plan["planHash"]]
    result = works(*approved)
    assert result["status"] == "ready" and result["ready"]
    assert result["package"] == plan["package"] and result["content"] == plan["content"]
    replay = works(*approved)
    assert replay["status"] == "unchanged" and replay["deployment"] == result["deployment"]
    live = json.loads(run(binary, "status", "--json", cwd=app))
    assert live["ready"] and live["state"] == "running"
    assert live["generation"] == live["observedGeneration"] == plan["generation"] + 1
    assert live["release"] == result["release"]

    def verify_deployment(report):
        rid = report["resource"]
        deployments = json.loads(run(binary, "deployments", "list", "--resource", rid, "--json"))
        builds = json.loads(run(binary, "builds", "list", "--resource", rid, "--json"))
        assert len(deployments["items"]) == len(builds["builds"]) == 1
        assert deployments["items"][0]["id"] == report["deployment"]
        rows = api(f"/v1/sources/resources/{rid}/uploads")["uploads"]
        assert len(rows) == 1 and rows[0]["status"] == "ready"
        build = api("/v1/builds/" + report["build"])
        assert build["status"] == "succeeded" and build["source"]["upload_id"] == rows[0]["id"]
        archive = list((root / "storage").rglob(rows[0]["id"].lower() + ".tar.zst"))
        assert len(archive) == 1
        decoded = subprocess.run(["zstd", "-d", "-q", "-c", archive[0]], env=env,
                                 capture_output=True, check=True, timeout=10)
        with tarfile.open(fileobj=io.BytesIO(decoded.stdout)) as uploaded:
            assert sorted(uploaded.getnames()) == sorted(expected_files)
            for name, content in expected_files.items():
                assert uploaded.extractfile(name).read() == content

    verify_deployment(result)
    print("Signed Works files matched. One test deployment reached ready. Replay reused it.")

    other = api("/v1/projects", {"name": "new-destination", "kind": "app"})
    placement = [*release, "--project", other["slug"], "--target", target["id"]]

    def resources():
        return json.loads(run(binary, "resources", "list", "--project", other["slug"],
                              "--env", "development", "--json"))

    group = api("/v1/compute/server-groups/west", {"selector": "zone=west"}, method="PUT")
    assert group["servers"] == []
    empty = works(*release, "--project", other["slug"], "--server-group", "west",
                  "--dry-run", expected=2)
    assert empty["status"] == "refused" and "no healthy workspace node" in empty["reason"]
    outside = works(*placement, "--server-group", "west", "--dry-run", expected=2)
    assert outside["status"] == "refused" and "outside the selected server group" in outside["reason"]
    assert resources() == []
    print("One rejected empty and mismatched server groups before creating resources.")

    proposal = works(*placement, "--dry-run")
    assert proposal["status"] == "planned" and proposal["environment"] == "development"
    assert proposal["projectSlug"] == other["slug"] and proposal["target"] == target["id"]
    assert proposal["create"]["placement"]["target"] == target["id"]
    assert proposal["create"]["spec"]["processes"][0]["ports"][0]["expose"] == "public"
    assert proposal["package"] == plan["package"] and proposal["planHash"] != plan["planHash"]
    assert works(*placement, expected=3)["status"] == "approval_required"
    assert works(*placement, "--approve-plan", plan["planHash"], expected=2)["status"] == "refused"
    assert resources() == []
    print("New resource plan reviewed. Missing and cross-project approvals wrote nothing.")
    confirm = [*placement, "--approve-plan", proposal["planHash"]]
    placed = works(*confirm)
    assert placed["status"] == "ready" and placed["ready"] and placed["resource"] != resource
    assert placed["target"] == target["id"] and placed["environment"] == "development"
    repeated = works(*confirm)
    assert repeated["status"] == "unchanged" and repeated["deployment"] == placed["deployment"]
    rows = resources()
    assert len(rows) == 1 and rows[0]["id"] == placed["resource"]
    assert rows[0]["current_release_id"] == placed["release"]
    assert rows[0]["generation"] == rows[0]["observed_generation"] == placed["generation"]
    verify_deployment(placed)
    print("New project resource reached ready with signed Works files. Replay created no duplicates.")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Run this smoke test with Python assertions enabled.")
    one = shutil.which("ever-one")
    if not one:
        raise SystemExit("Install ever-one on PATH first.")
    # Keep pg_ctl's command-line socket directory free of shell metacharacters.
    with tempfile.TemporaryDirectory(prefix="works-resource-", dir="/tmp") as home:
        exercise(home, Path(one).resolve())
