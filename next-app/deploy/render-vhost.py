import re
import sys
from pathlib import Path


UPSTREAM_MAP = r'''map "$host:$uri" $people_nexa_web_upstream {
    default http://127.0.0.1:3001;
    ~^peoplenexa\.in:(?:/iclock|/api/iclock)(?:/|$) http://127.0.0.1:3001;
    ~^peoplenexa\.in:/api/cron/ http://127.0.0.1:3001;
    ~^peoplenexa\.in:/api/integrations/ebio/webhook/?$ http://127.0.0.1:3001;
    ~^peoplenexa\.in: http://127.0.0.1:3012;
}

'''
TARGET_LOCATIONS = {"/", "/_next/static/", "= /api/health"}


def render(source):
    if "$people_nexa_web_upstream" in source:
        raise ValueError("The input already contains the new upstream map")
    blocks = re.split(r"(?m)(?=^server[ \t]*\{)", source)
    tls = [
        entry for entry in blocks
        if re.search(r"(?m)^\s*listen\s+443\b.*\bssl\b", entry)
        and re.search(r"(?m)^\s*server_name\s+peoplenexa\.in\s+\*\.peoplenexa\.in\s*;", entry)
    ]
    if len(tls) != 1:
        raise ValueError("The expected People Nexa TLS server block was not found exactly once")
    target = tls[0]
    location = None
    seen = set()
    lines = []
    for line in target.splitlines(keepends=True):
        header = re.match(r"^\s+location\s+(.+?)\s*\{", line)
        if header:
            location = " ".join(header[1].split())
        if location in TARGET_LOCATIONS and re.match(r"^\s+proxy_pass\s+", line):
            if location in seen or not re.fullmatch(r"\s+proxy_pass\s+http://127\.0\.0\.1:3001;\s*", line):
                raise ValueError("The upstream differs from the expected legacy configuration")
            line = line.replace("http://127.0.0.1:3001", "$people_nexa_web_upstream")
            seen.add(location)
        lines.append(line)
    if seen != TARGET_LOCATIONS:
        raise ValueError("The root, static assets, and health locations must all be present")
    return UPSTREAM_MAP + source.replace(target, "".join(lines), 1)


if __name__ == "__main__":
    sys.stdout.write(render(Path(sys.argv[1]).read_text(encoding="utf-8")))
