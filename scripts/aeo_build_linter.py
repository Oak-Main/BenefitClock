#!/usr/bin/env python3
"""Validate published source sections and generate their static Markdown mirrors."""

import argparse
from datetime import date
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urlsplit


SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z")
ROUTE = re.compile(r"/(?:[a-z0-9-]+(?:/[a-z0-9-]+)*/?)?\Z")
BLOCK = {
    "address", "article", "aside", "blockquote", "br", "caption", "dd", "details", "div",
    "dl", "dt", "figcaption", "figure", "footer", "h1", "h2", "h3", "h4", "h5", "h6",
    "header", "hr", "li", "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tr", "ul",
}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
SKIP = {"script", "style", "template", "form", "noscript"}
MAX_WORDS = 400


def require(condition, message):
    if not condition:
        raise ValueError(message)


def field(record, key):
    value = record.get(key)
    require(isinstance(value, str) and value.strip() == value and bool(value), f"Missing or invalid {key}")
    require(not any(ord(character) < 32 for character in value), f"Control character in {key}")
    return value


def records(record, key):
    value = record.get(key)
    require(isinstance(value, list) and all(isinstance(item, dict) for item in value), f"Invalid {key}")
    return value


def https_url(url):
    parsed = urlsplit(url)
    require(parsed.scheme == "https" and bool(parsed.hostname) and parsed.netloc == parsed.hostname, f"Invalid HTTPS URL: {url}")
    require(not any(character.isspace() or character in "<>\\" for character in url), f"Invalid URL: {url}")
    return parsed


def parse_date(value):
    parsed = date.fromisoformat(value)
    require(parsed.isoformat() == value, f"Use YYYY-MM-DD for {value}")
    return parsed


def load_config(path):
    config = json.loads(path.read_text(encoding="utf-8"))
    require(isinstance(config, dict) and config.get("version") == 1, "Expected AEO config version 1")
    origin = field(config, "origin")
    parsed = https_url(origin)
    require(origin == f"https://{parsed.hostname}", "Origin must be an HTTPS hostname")
    field(config, "name")
    field(config, "description")
    facts = {}
    for fact in records(config, "canonical_facts"):
        identifier = field(fact, "id")
        require(SLUG.fullmatch(identifier) and identifier not in facts, f"Invalid or duplicate fact: {identifier}")
        for key in ("value", "jurisdiction", "applies_to", "source_title"):
            field(fact, key)
        https_url(field(fact, "source_url"))
        parse_date(field(fact, "effective_on"))
        verified = parse_date(field(fact, "verified_on"))
        require(verified <= date.today(), f"Future verification date: {identifier}")
        facts[identifier] = fact

    pages = records(config, "pages")
    require(bool(pages), "Expected at least one public page")
    page_ids = set()
    for page in pages:
        identifier = field(page, "id")
        require(SLUG.fullmatch(identifier) and identifier not in page_ids, f"Invalid or duplicate page: {identifier}")
        page_ids.add(identifier)
        route = field(page, "path")
        require(ROUTE.fullmatch(route), f"Invalid public page route: {route}")
        source = field(page, "file")
        parts = source.split("/")
        require(all(SLUG.fullmatch(part) for part in parts[:-1]) and source.endswith(".html") and SLUG.fullmatch(parts[-1][:-5]), f"Invalid HTML output path: {source}")
        for key in ("title", "description", "section"):
            field(page, key)
        identifiers = page.get("fact_ids")
        require(isinstance(identifiers, list) and all(isinstance(item, str) and item in facts for item in identifiers), f"Unknown fact in {identifier}")
        require(len(set(identifiers)) == len(identifiers), f"Duplicate fact in {identifier}")
        blacklist = page.get("stale_blacklist", [])
        require(isinstance(blacklist, list) and all(isinstance(item, str) and item.strip() for item in blacklist), f"Invalid stale blacklist in {identifier}")

    queries = set()
    for query in records(config, "fanout_queries"):
        question = field(query, "query")
        page_id = field(query, "page_id")
        require(page_id in page_ids and question not in queries, f"Invalid or duplicate fan-out query: {question}")
        queries.add(question)
    return config, facts


class SourceSection(HTMLParser):
    def __init__(self, section_id):
        super().__init__(convert_charrefs=True)
        self.section_id = section_id
        self.found = 0
        self.stack = []
        self.parts = []
        self.links = set()
        self.canonicals = []
        self.noindex = False
        self.autosubmit = False
        self.tables = []

    def handle_starttag(self, tag, entries):
        attrs = dict(entries)
        self.autosubmit |= "toolautosubmit" in attrs
        if tag == "meta" and (attrs.get("name") or "").lower() in {"robots", "googlebot"}:
            self.noindex |= bool(re.search(r"\b(?:noindex|none)\b", attrs.get("content") or "", re.I))
        if tag == "link" and "canonical" in (attrs.get("rel") or "").lower().split():
            self.canonicals.append(attrs.get("href"))
        parent_hidden = bool(self.stack and self.stack[-1][1])
        parent_selected = bool(self.stack and self.stack[-1][2])
        hidden = parent_hidden or tag in SKIP or "hidden" in attrs or attrs.get("aria-hidden") == "true"
        matches = attrs.get("id") == self.section_id
        if matches:
            self.found += 1
            require(tag not in VOID and not hidden, f"Section is not a visible container: {self.section_id}")
        selected = matches or parent_selected
        if tag not in VOID:
            self.stack.append((tag, hidden, selected))
        if hidden or not selected:
            return
        if tag == "a" and attrs.get("href"):
            self.links.add(attrs["href"])
        if tag == "table":
            self.tables.append(False)
        if tag == "caption" and self.tables:
            self.tables[-1] = True
        if tag in BLOCK:
            self.parts.append("\n")
        if tag in {"th", "td"}:
            self.parts.append(" | ")

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, -1, -1):
            opened_tag, hidden, selected = self.stack[index]
            if opened_tag == tag:
                if tag in BLOCK and selected and not hidden:
                    self.parts.append("\n")
                del self.stack[index:]
                break

    def handle_data(self, data):
        if self.stack and self.stack[-1][2] and not self.stack[-1][1]:
            self.parts.append(re.sub(r"\s+", " ", data))


def markdown_text(value):
    return re.sub(r"([\\<>&`*_\[\]])", r"\\\1", value)


def render(config, facts, build_dir):
    origin = config["origin"]
    artifact_index = [f"# {markdown_text(config['name'])}", "", f"> {markdown_text(config['description'])}", "", "## Public guides", ""]
    outputs = {}
    for page in config["pages"]:
        artifact = f"aeo/{page['id']}.md"
        source = (build_dir / page["file"]).resolve()
        require(source.is_relative_to(build_dir), f"HTML outside build directory: {page['file']}")
        parsed = SourceSection(page["section"])
        parsed.feed(source.read_text(encoding="utf-8-sig"))
        parsed.close()
        canonical = origin + page["path"]
        require(parsed.canonicals == [canonical], f"Expected exactly one canonical for {page['path']}: {canonical}")
        require(not parsed.noindex, f"Cannot mirror a noindex page: {page['path']}")
        require(not parsed.autosubmit, f"WebMCP form autosubmit is enabled: {page['path']}")
        require(parsed.found == 1 and not any(selected for _, _, selected in parsed.stack),
                f"Expected exactly one complete section: {page['section']}")
        require(all(parsed.tables), f"Missing table caption: {page['path']}")
        lines = [line.strip(" |") for line in "".join(parsed.parts).splitlines() if line.strip(" |")]
        words = " ".join(" ".join(lines).split())
        require(0 < len(words.split()) <= MAX_WORDS, f"Section must contain 1–{MAX_WORDS} words: {page['section']}")
        for stale in page.get("stale_blacklist", []):
            require(" ".join(stale.split()).casefold() not in words.casefold(), f"Stale statement in {page['section']}: {stale}")

        title = markdown_text(page["title"])
        output = [f"# {title}", "", f"[Read the public page](<{canonical}>)", ""]
        output.extend(markdown_text(line) for line in lines)
        selected = [facts[identifier] for identifier in page["fact_ids"]]
        if selected:
            output += ["", "## Sources", ""]
        for fact in selected:
            require(" ".join(fact["value"].split()).casefold() in words.casefold(), f"Missing expected value for {fact['id']}")
            require(fact["source_url"] in parsed.links, f"Missing exact source link for {fact['id']}")
            source_title = markdown_text(fact["source_title"])
            output.append(f"- [{source_title}](<{fact['source_url']}>) · {markdown_text(fact['applies_to'])} · verified {fact['verified_on']}")
        outputs[artifact] = "\n".join(output) + "\n"
        description = markdown_text(page["description"])
        artifact_index.append(f"- [{title}](<{origin}/{artifact}>) – {description}")

    outputs["llms.txt"] = "\n".join(artifact_index) + "\n"
    return outputs


def verify_or_write(outputs, build_dir, write):
    for relative, content in outputs.items():
        for directory in (build_dir, build_dir / "_aeo_kv"):
            target = directory / relative
            require(target.resolve().is_relative_to(build_dir), f"AEO output outside build directory: {target}")
            expected = content.encode("utf-8")
            if write:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(expected)
            else:
                require(target.is_file() and target.read_bytes() == expected, f"Missing or stale AEO output: {target}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--build-dir", type=Path, required=True)
    parser.add_argument("--write", action="store_true", help="Generate outputs. The default verifies existing outputs.")
    args = parser.parse_args()
    try:
        config, facts = load_config(args.config)
        build_dir = args.build_dir.resolve(strict=True)
        outputs = render(config, facts, build_dir)
        verify_or_write(outputs, build_dir, args.write)
        action = "Generated" if args.write else "Verified"
        print(f"{action} {len(outputs)} public AEO files for {config['origin']}")
    except (OSError, ValueError) as error:
        parser.exit(1, f"AEO build gate: {error}\n")


if __name__ == "__main__":
    main()
