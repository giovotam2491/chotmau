"""Build ChốtMẫu Knowledge Graph + Obsidian Wiki using graphifyy."""
from pathlib import Path
from graphify.detect import detect
from graphify.extract import extract
from graphify.build import build_from_json
from graphify.cluster import cluster, score_all
from graphify.analyze import god_nodes, surprising_connections, suggest_questions
from graphify.report import generate
from graphify.export import to_json, to_html
from graphify.wiki import to_wiki

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "graphify-out"
OUT.mkdir(parents=True, exist_ok=True)

detection = detect(ROOT)
code_files = [
    Path(f) for f in detection["files"].get("code", [])
    if "/vendor/" not in f.replace("\\", "/")
]
extraction = extract(code_files)

G = build_from_json(extraction, directed=False, root=ROOT)
communities = cluster(G, cache_dir=OUT)
cohesion = score_all(G, communities)
labels = {cid: f"Cụm {cid + 1}" for cid in communities}
gods = god_nodes(G)
surprises = surprising_connections(G, communities)
questions = suggest_questions(G, communities, labels)

to_json(G, communities, str(OUT / "graph.json"), force=True, community_labels=labels)
to_html(G, communities, str(OUT / "graph.html"), community_labels=labels)
wiki_count = to_wiki(G, communities, OUT / "wiki", community_labels=labels, cohesion=cohesion, god_nodes_data=gods)
report = generate(
    G,
    communities,
    cohesion,
    labels,
    gods,
    surprises,
    detection,
    {"input": 0, "output": 0},
    str(ROOT),
    suggested_questions=questions,
    obsidian=True,
)
(OUT / "GRAPH_REPORT.md").write_text(report, encoding="utf-8")

print(f"Graphify hoàn tất: {G.number_of_nodes()} nodes, {G.number_of_edges()} edges, {len(communities)} cụm, {wiki_count} trang wiki.")
