"""Runs hourly on Holo's PC (task "HH Dashboard Store Totals"): full order history + customer counts -> data/home.json.
GitHub's app sees only 60 days of orders and no customers. Own clone, reset to origin each run. Aggregates only."""
import io, os, subprocess, sys
if sys.stdout is None:  # pythonw has no console
    sys.stdout = sys.stderr = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, "C:/HOLO_CONTROL/upsell_engine")
NW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def run(*a, **k):
    return subprocess.run(a, cwd=R, creationflags=NW, capture_output=True, text=True, timeout=240, **k)


def main():
    import gql
    env = {**os.environ, "SHOPIFY_TOKEN": gql.token(), "HOME_DAYS": "92", "PYTHONIOENCODING": "utf-8", "PYTHONDONTWRITEBYTECODE": "1"}
    msg = "failed"
    for _ in range(3):
        if run("git", "fetch", "-q", "origin", "main").returncode:
            msg = "fetch failed"; continue
        run("git", "reset", "-q", "--hard", "origin/main")
        c = run(sys.executable.replace("pythonw", "python"), "collector/home_orders.py", env=env)
        if c.returncode:
            msg = "totals failed: " + c.stderr[-300:]; break
        run("git", "add", "data/home.json")
        run("git", "-c", "user.name=hh-dashboard-bot", "-c", "user.email=noreply@holohunterz.com", "commit", "-qm", "Store totals [home]")
        p = run("git", "push", "-q", "origin", "HEAD:main")
        if p.returncode == 0:
            msg = "ok " + c.stdout.strip()[-60:]; break
        msg = "push failed"
    import datetime
    open(os.path.join(R, "..", "hh-dash-home.log"), "a", encoding="utf-8").write(f"{datetime.datetime.now():%Y-%m-%d %H:%M} {msg}\n")
    return 0 if msg.startswith("ok") else 1


if __name__ == "__main__":
    sys.exit(main())
