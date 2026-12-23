"""Exporta os modelos treinados (modelos/*.json) para a Web App (app/js/models-data.js).

Ponte reproduzível entre a Via A (Investigação) e a Via B (Web App), em Python
3.10+ stdlib apenas (DEC-03, DEC-11).
"""
import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MODELOS_DIR = ROOT / "modelos"
DESTINO_WEB = ROOT / "sueca-nuggers-web" / "app" / "js" / "models-data.js"

CAMPOS_DAG = (
    "usar_anti_mad",
    "defesa",
    "soma_constante",
    "valores",
    "coeficientes",
    "abertura",
    "desempate",
)
CAMPOS_TV = ("w_log_sigma", "w_mu", "sigma_max", "sigma_min")


def _filtrar(dados, campos, origem):
    em_falta = [c for c in campos if c not in dados]
    if em_falta:
        raise KeyError(f"Campos em falta em {origem}: {', '.join(em_falta)}")
    return {c: dados[c] for c in campos}


def construir_bundle(modelos_dir=MODELOS_DIR):
    """Lê os JSONs oficiais da Via A e devolve o dicionário compacto para a Web App."""
    modelos_dir = Path(modelos_dir)
    p_todos = modelos_dir / "modelo_dag_todos.json"
    p_maior = modelos_dir / "modelo_dag_maior.json"
    p_tv = modelos_dir / "modelo_tv_hap2.json"

    dag_todos = json.loads(p_todos.read_text(encoding="utf-8"))
    dag_maior = json.loads(p_maior.read_text(encoding="utf-8"))
    tv = json.loads(p_tv.read_text(encoding="utf-8"))

    return {
        "dag_todos": _filtrar(dag_todos, CAMPOS_DAG, p_todos.name),
        "dag_maior": _filtrar(dag_maior, CAMPOS_DAG, p_maior.name),
        "tv": _filtrar(tv, CAMPOS_TV, p_tv.name),
    }


def serializar_js(bundle):
    payload = json.dumps(bundle, ensure_ascii=False, separators=(",", ":"))
    return f"window.SUECA_MODELS = {payload};\n"


def ler_bundle_js(caminho=DESTINO_WEB):
    texto = Path(caminho).read_text(encoding="utf-8").strip()
    prefixo = "window.SUECA_MODELS"
    if not texto.startswith(prefixo) or "=" not in texto:
        raise ValueError(f"Formato inesperado em {caminho}")
    corpo = texto.split("=", 1)[1].strip()
    if corpo.endswith(";"):
        corpo = corpo[:-1].strip()
    return json.loads(corpo)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--modelos-dir", default=str(MODELOS_DIR),
                   help="Pasta com modelo_dag_todos.json, modelo_dag_maior.json e modelo_tv_hap2.json")
    p.add_argument("--destino", default=str(DESTINO_WEB),
                   help="Ficheiro JS de destino na Web App")
    p.add_argument("--verificar", action="store_true",
                   help="Verifica se o ficheiro JS atual coincide com modelos/*.json sem escrever")
    args = p.parse_args()

    bundle = construir_bundle(args.modelos_dir)
    destino = Path(args.destino)

    if args.verificar:
        atual = ler_bundle_js(destino)
        if atual == bundle:
            print(f"OK: {destino} está sincronizado com {args.modelos_dir}.")
            return
        diffs = [k for k in bundle if atual.get(k) != bundle[k]]
        raise SystemExit(
            f"DESATUALIZADO: {destino} difere de {args.modelos_dir} em: {', '.join(diffs)}"
        )

    conteudo = serializar_js(bundle)
    destino.write_text(conteudo, encoding="utf-8")
    print(f"Exportado: {destino} ({len(conteudo.encode('utf-8'))} bytes)")


if __name__ == "__main__":
    main()
