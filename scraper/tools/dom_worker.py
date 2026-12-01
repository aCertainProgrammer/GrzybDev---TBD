"""Optional offline HTML backend. Executes exactly the selector plan from TypeScript."""
import copy
import json
import re
import sys
from bs4 import BeautifulSoup


def clean(text):
    return re.sub(r"\s+", " ", text.replace("\u200b", " ")).strip()


def extract(scope, query):
    nodes = scope.select(query["select"]) if query.get("select") else [scope]
    if query.get("next"):
        following = []
        for node in nodes:
            sibling = node.find_next_sibling()
            if sibling and sibling in node.parent.select(query["next"]):
                following.append(sibling)
        nodes = following

    def value(node):
        if query.get("fields"):
            return {k: extract(node, q) for k, q in query["fields"].items()}
        if query.get("attr"):
            result = node.attrs.get(query["attr"], "") if node else ""
            return " ".join(result) if isinstance(result, list) else result
        if not node:
            return ""
        if node.name == "script":
            return clean(node.string or node.get_text())
        node = copy.copy(node)
        for tag in node.select("script,style,noscript"):
            tag.decompose()
        for tag in node.select("br"):
            tag.replace_with("\n")
        for tag in node.select("p,li,div,h1,h2,h3,h4,h5,h6,section,tr"):
            tag.append("\n")
        text = node.get_text()
        if query.get("lines"):
            return "\n".join(filter(None, (clean(line) for line in text.splitlines())))
        return clean(text)

    return [value(n) for n in nodes] if query.get("many") else value(nodes[0] if nodes else None)


try:
    data = json.load(sys.stdin)
    soup = BeautifulSoup(data["html"], "html.parser")
    result = {k: extract(soup, q) for k, q in data["plan"].items()}
    json.dump(result, sys.stdout, ensure_ascii=False)
except Exception as error:
    print(str(error), file=sys.stderr)
    sys.exit(1)
