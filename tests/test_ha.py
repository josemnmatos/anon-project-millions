"""Executar com python -m unittest -v."""
import random
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
for _p in (ROOT / "motor", ROOT / "experiencias"):
    if str(_p) not in sys.path:
        sys.path.insert(0, str(_p))

import sueca_ha as s


class TestHA(unittest.TestCase):
    def setUp(self):
        self.mao = tuple("AC 7C KC 4C AO 3O 7E 5E 2E 3P".split())
        self.zero = dict.fromkeys("ABC", 0)

    def test_premios(self):
        for b in range(45, 116):
            self.assertEqual(s.premio(b), sum(x <= b for x in range(45, 116, 10)))
        for b in (44, 116, 45.5):
            self.assertRaises(ValueError, s.premio, b)

    def test_alvo(self):
        for t, c, f in [(54, "AO", 65), (60, "KO", 64), (65, None, 65),
                        (69, "KE", 65), (70, "7E", 60), (75, "6C", 75)]:
            self.assertEqual(s.resolver(65, t, c)[1:], (f, f >= 65))

    def test_empate(self):
        self.assertEqual(s.marcar(dict(A=6, B=8, C=7), "A", 75, False),
                         dict(A=6, B=12, C=11))

    def test_desempate_maior(self):
        self.assertEqual(s.vencedores_partida(dict(A=4, B=10, C=11), "todos"), "BC")
        self.assertEqual(s.vencedores_partida(dict(A=4, B=10, C=11), "maior"), "C")
        self.assertEqual(s.vencedores_partida(dict(A=4, B=10, C=10), "maior"), "BC")
        self.assertEqual(s.vencedores_partida(dict(A=6, B=12, C=11), "maior"), "B")
        self.assertEqual(s.vencedores_partida(dict(A=9, B=9, C=9), "maior"), "")
        self.assertRaises(ValueError, s.vencedores_partida, dict(A=10, B=0, C=0), "invalido")

    def test_modelo_desempate_maior(self):
        from licitacao_prob import Modelo, estado
        from experiencia_limiares import destino

        dados = dict(coeficientes=[0, 1, -1], transicoes=[[1, True, 0.6], [1, False, 0.4]],
                     defesa=[], abertura=[])
        m_todos = Modelo(dados, desempate="todos")
        m_maior = Modelo(dados, desempate="maior")
        self.assertEqual(m_todos.v((10, 11, 4)), 1.0)
        self.assertEqual(m_maior.v((10, 11, 4)), 0.0)
        self.assertEqual(m_maior.v((11, 10, 4)), 1.0)
        self.assertEqual(m_maior.v((10, 10, 4)), 1.0)
        # Em (8, 4, 9) com o líder (4) a perder uma aposta de 2 pts -> (10, 4, 11)
        self.assertEqual(m_todos.v(estado((8, 4, 9), 1, 2, False)), 1.0)
        self.assertEqual(m_maior.v(estado((8, 4, 9), 1, 2, False)), 0.0)
        self.assertEqual(destino((8, 4, 9), (1, 2, False), desempate="todos"), -2)
        self.assertEqual(destino((8, 4, 9), (1, 2, False), desempate="maior"), -1)
        self.assertEqual(destino((8, 4, 8), (1, 2, False), desempate="maior"), -2)

    def test_trunfo_e_trocas(self):
        self.assertEqual(s.escolher_trunfo(self.mao), "C")
        self.assertEqual(set(s.escolher_descartes(self.mao, "C")), {"3P","2E","3O"})
        self.assertEqual(s.escolher_descartes(tuple(f+"C" for f in s.ORDEM), "C"), ())

    def test_licitar(self):
        self.assertEqual(s.licitar(66, 52, 0, 0), (55, 63))
        self.assertEqual(s.licitar(66, 52, 9, 0)[0], 53)
        self.assertIsNone(s.licitar(66, 63, 0, 0)[0])
        self.assertIsNone(s.licitar(130, 115, 0, 0)[0])

    def test_perfis_licitacao(self):
        b, c, a, d = (s.PERFIS[t] for t in ("HA-B", "HA-C", "HA-A", "HA-D"))
        self.assertEqual(s.licitar(66, None, 0, 0, b), (55, 63))
        self.assertEqual(s.licitar(66, None, 0, 0, c), (45, 58))
        self.assertEqual(s.licitar(66, None, 0, 0, a), (65, 68))
        self.assertEqual(s.licitar(66, None, 0, 0, d), (55, 63))
        self.assertEqual(s.licitar(66, 54, 0, 0, d), (None, 53))
        self.assertIs(s.PERFIS["HA"], b)

    def test_perfis_usam_jogo_heuristico(self):
        for perfil in s.PERFIS:
            agentes = dict.fromkeys("ABC", perfil)
            with patch.object(s, "jogar", wraps=s.jogar) as jogar, \
                 patch.object(s, "escolher_trunfo", wraps=s.escolher_trunfo) as trunfo, \
                 patch.object(s, "escolher_descartes", wraps=s.escolher_descartes) as descartar:
                ronda = s.ronda("42/1/1", "C", self.zero, agentes)
                self.assertEqual(len(ronda["notas"]), 3)
                self.assertEqual(jogar.call_count, 30)
                self.assertEqual(trunfo.call_count, 1)
                self.assertEqual(descartar.call_count, 1)

    def test_ha_b_reproduz_ha(self):
        original = s.simular(10, 42, ["HA"] * 3)
        novo = s.simular(10, 42, ["HA-B"] * 3)
        original["agentes"] = novo["agentes"]
        original["desempenho"]["HA-B"] = original["desempenho"].pop("HA")
        self.assertEqual(original, novo)

    def test_politica_experimental_ve_so_informacao_publica(self):
        vistas = []

        def observar(vista):
            vistas.append(vista)
            return 45 if vista.atual is None else None

        agentes = dict(A='teste', B='HA-B', C='HA-C')
        with patch.object(s, 'jogar', wraps=s.jogar) as jogar:
            ronda = s.ronda('42/1/1', 'C', self.zero, agentes, {'teste': observar})
        self.assertEqual(jogar.call_count, 30)
        for vista in vistas:
            self.assertEqual(vista.eu, 'A')
            self.assertEqual(vista.nota, max(ronda['notas']['A'].values()))
            self.assertEqual(vista.pontos, (0, 0, 0))
            self.assertFalse(any(hasattr(vista, atributo) for atributo in ('monte', 'maos', 'notas', 'teto', 'chave')))

    def test_limiar_na_ultima_ronda(self):
        from licitacao_prob import Modelo, estado

        modelo = Modelo(dict(coeficientes=[0, 1, -1], transicoes=[[1, True, 0.6], [1, False, 0.4]],
                             defesa=[], abertura=[]))
        pontos = (9, 9, 0)
        vp = 0.6 * modelo.v(estado(pontos, 1, 1, True)) + 0.4 * modelo.v(estado(pontos, 1, 1, False))
        self.assertAlmostEqual(modelo.limiar(pontos, 46, vp), 0.4)
        self.assertEqual(modelo.v((10, 10, 0)), 1.0)
        self.assertEqual(modelo.v((9, 10, 0)), 0.0)

    def test_transicao_condicional_ao_marcador(self):
        from experiencia_limiares import DESTINOS, CODIGO_TRANS, codigo, resolver_valores

        transicao = CODIGO_TRANS[0, 1, True]
        self.assertEqual(DESTINOS[codigo((9, 9, 8))][transicao], -2)
        self.assertEqual(DESTINOS[codigo((0, 0, 0))][transicao], codigo((1, 0, 0)))
        counts = [[0] * len(DESTINOS[0]) for _ in DESTINOS]
        for linha in counts:
            linha[transicao] = 1
        self.assertEqual(resolver_valores(counts), [1.0] * 1000)

    def test_reutilizar_contrato_preserva_resultado(self):
        from experiencia_limiares import CODIGO_TRANS, conta_contrato

        agentes = dict(A='HA-B', B='HA-C', C='HA-B')
        for chave, pontos in [('123/1', self.zero), ('123/2', dict(A=7, B=8, C=9))]:
            r = s.ronda(chave, 'A', pontos, agentes)
            esperado = CODIGO_TRANS[s.JOGADORES.index(r['apostador']), r['premio'], r['ganhou']]
            self.assertEqual(conta_contrato(chave, 'A', r['apostador'], r['aposta']), esperado)

    def test_voltar_a_licitar(self):
        with patch.object(s, "licitar", side_effect=[(b, 70) for b in (None,49,None,55,None,None)]):
            a,b,h,f = s.leilao("A", "B", dict.fromkeys("ABC","HA"), self.zero,
                               {j:{"C":70} for j in "ABC"}, dict.fromkeys("ABC"))
        self.assertEqual((a,b,len(h),f), ("A",55,6,False))

    def test_sorteio(self):
        a,b,h,f = s.leilao("A", "C", dict.fromkeys("ABC","HA"), self.zero,
                           {j:{"P":20} for j in "ABC"}, dict.fromkeys("ABC"))
        self.assertEqual((a,b,len(h),f), ("C",45,3,True))

    def test_assistir(self):
        self.assertEqual(s.legais(self.mao, (("B","AP"),)), ("3P",))
        self.assertEqual(s.ganhar((("B","AC"),("C","2E"),("A","7C")), "E"), "C")
        self.assertEqual(s.ganhar((("B","KC"),("C","7C"),("A","AE")), "P"), "C")

    def test_poupar_as(self):
        v = s.Vista("A", ("QC","AC","6C","KC"), "A", 55, "P", (("B","2C"),("C","4C")))
        self.assertEqual(s.jogar(v)[0], "6C")

    def test_carregar_parceiro(self):
        v = s.Vista("A", ("QC","7C","6C","KC"), "B", 55, "P", (("B","2C"),("C","AC")))
        self.assertEqual(s.jogar(v)[0], "7C")

    def test_alvo_provisorio(self):
        for t, c in ((61,"6P"), (65,"3O")):
            v = s.Vista("A", ("6P","3O"), "A", 65, "P", (("B","2C"),("C","KC")), total=t)
            self.assertEqual(s.jogar(v)[0], c)

    def test_memoria_e_privacidade(self):
        v = s.Vista("A", ("2C","3O"), "A", 55, "P",
                    jogadas=(("A","AC"),("B","2O"),("C","6C")), descartes=("QP",))
        incertas, faltas = v.memoria()
        self.assertEqual(faltas["B"], {"C"})
        self.assertNotIn("QP", incertas)
        self.assertEqual(len(incertas), 34)
        self.assertFalse(hasattr(v, "monte") or hasattr(v, "maos"))

    def test_vistas_reais(self):
        with patch.object(s, "jogar", wraps=s.jogar) as observado:
            d = s.ronda("42/1/1", "C", self.zero, dict.fromkeys("ABC","HA"))
        self.assertEqual(observado.call_count, 30)
        for i, chamada in enumerate(observado.call_args_list):
            v = chamada.args[0]
            self.assertEqual(v.descartes, d["descarte"] if v.eu==v.apostador else ())
            self.assertEqual(len(v.jogadas)+len(v.mesa), i)
            self.assertEqual(len(v.mao), 10-i//3)

    def test_repeticao(self):
        cfg = ["HA","curta","uniforme"]
        self.assertEqual(s.simular(5, 33, cfg, rodar=True), s.simular(5, 33, cfg, rodar=True))

    def test_reconstituir_rondas(self):
        for i in range(120):
            chave = str(i)
            cfg = dict(zip("ABC", ("HA","curta","HA") if i%2 else ("HA",)*3))
            d = s.ronda(chave, "A", self.zero, cfg)
            deck = list(s.BARALHO)
            random.Random(chave).shuffle(deck)
            a, k = d["apostador"], len(d["descarte"])
            maos = {j:deck[pos:30:3] for pos,j in enumerate("BCA")}
            self.assertEqual(d["recebidas"], deck[30:30+k])
            for c in d["descarte"]:
                maos[a].remove(c)
            maos[a] += d["recebidas"]
            j, pontos = a, 0
            for v in d["vazas"]:
                for jogador, c in v["mesa"]:
                    self.assertEqual(jogador, j)
                    n = v["mesa"][0][1][1]
                    if any(x[1]==n for x in maos[j]):
                        self.assertEqual(c[1], n)
                    maos[j].remove(c)
                    j = s.seguinte(j)
                j = v["vencedor"]
                pontos += v["valor"] if j == a else 0
            self.assertFalse(any(maos.values()))
            self.assertEqual(pontos,d["total"])
            self.assertEqual(d["carta"], None if pontos==d["aposta"] else deck[30+k])

    def test_modelo_soma_constante(self):
        from licitacao_prob import Modelo

        dados = dict(coeficientes=[0, 1, -1], transicoes=[[1, True, 0.6], [1, False, 0.4]],
                     defesa=[], abertura=[])
        m_todos_v1 = Modelo(dados, desempate="todos", soma_constante=False)
        m_todos_sc = Modelo(dados, desempate="todos", soma_constante=True)
        m_maior_sc = Modelo(dados, desempate="maior", soma_constante=True)
        # Empate exato (10, 10, 4) -> 1.0 em v1.0, 0.5 em soma constante
        self.assertEqual(m_todos_v1.v((10, 10, 4)), 1.0)
        self.assertEqual(m_todos_sc.v((10, 10, 4)), 0.5)
        self.assertEqual(m_maior_sc.v((10, 10, 4)), 0.5)
        # Empate assimétrico (10, 11, 4) -> 0.5 em todos(sc), 0.0/1.0 em maior(sc)
        self.assertEqual(m_todos_sc.v((10, 11, 4)), 0.5)
        self.assertEqual(m_todos_sc.v((11, 10, 4)), 0.5)
        self.assertEqual(m_maior_sc.v((10, 11, 4)), 0.0)
        self.assertEqual(m_maior_sc.v((11, 10, 4)), 1.0)

    def test_dag_canonico_pagamento_e_contrato(self):
        from dag_equilibrio import canonico_com_ordem, pagamento_terminal, venceu_contrato

        canon, ordem = canonico_com_ordem((8, 4, 9))
        self.assertEqual(canon, (4, 8, 9))
        self.assertEqual(ordem, (1, 0, 2))
        self.assertIsNone(pagamento_terminal((9, 9, 9), "maior", True))
        self.assertEqual(pagamento_terminal((4, 10, 11), "maior", True), (0.0, 0.0, 1.0))
        self.assertEqual(pagamento_terminal((4, 10, 11), "todos", True), (0.0, 0.5, 0.5))
        self.assertEqual(pagamento_terminal((4, 10, 10), "maior", True), (0.0, 0.5, 0.5))
        self.assertEqual(pagamento_terminal((4, 10, 10), "maior", False), (0.0, 1.0, 1.0))
        # Física Bullseye / Lucky / Unlucky
        self.assertTrue(venceu_contrato(65, 65, 11))
        self.assertTrue(venceu_contrato(65, 54, 11))
        self.assertFalse(venceu_contrato(65, 54, 10))
        self.assertTrue(venceu_contrato(65, 69, 4))
        self.assertFalse(venceu_contrato(65, 69, 10))
        self.assertTrue(venceu_contrato(65, 76, 11))

    def test_dag_anti_mad_traps(self):
        from dag_equilibrio import _tabela_anti_mad, tabela_transicoes_estado

        # Estados terminais em 8-8-9 (maior, soma constante): se um 8 propõe r>=2, o outro 8 fica com 0 em ambos os ramos
        v_dummy = {(a, b, c): (1 / 3, 1 / 3, 1 / 3)
                   for a in range(10) for b in range(a, 10) for c in range(b, 10)}
        q_med = {r: 0.5 for r in range(1, 9)}
        trans_889 = tabela_transicoes_estado((8, 8, 9), v_dummy, "maior", True)
        anti_889 = _tabela_anti_mad(trans_889, q_med)
        # Em (8,8,9), se o jogador 2 (com 9) propõe r=1 (ganha 8-8-10 -> 0 para ambos os 8; perde 9-9-9 -> >0) não é MAD;
        # mas se propõe r=2 (ganha 8-8-11 -> 0; perde 10-10-9 -> 0.5), não é MAD.
        # Já se o jogador 0 (com 8) propõe r=2 (ganha 10-8-9 -> 0 para jog 1 e 2; perde 8-10-11 -> 0 para jog 1!), jog 1 fica condenado!
        self.assertIn((0, 2), anti_889)
        self.assertIn((1, 2), anti_889)
        self.assertAlmostEqual(anti_889[(0, 2)], 0.0, places=9)
        # Em (4,8,9), se o jogador 0 (com 4) propõe r=2 (ganha 6-8-9; perde 4-10-11 -> jog 1 tem 0 se perder, >0 se ganhar) não é MAD,
        # mas se o jogador 2 (com 9) propõe r=2 (ganha 4-8-11 -> 0 para jog 0; perde 6-10-9 -> 0 para jog 0!), jog 0 fica condenado!
        trans_489 = tabela_transicoes_estado((4, 8, 9), v_dummy, "maior", True)
        anti_489 = _tabela_anti_mad(trans_489, q_med)
        self.assertIn((2, 2), anti_489)
        # Em (0,0,0) não há qualquer armadilha MAD
        trans_000 = tabela_transicoes_estado((0, 0, 0), v_dummy, "maior", True)
        self.assertEqual(_tabela_anti_mad(trans_000, q_med), {})

    def test_modelo_tv_features_e_hipergeometrica(self):
        from modelo_tv import N_FEATURES, extrair_features

        # Mão com os 4 Ases -> probabilidade hipergeométrica de Ás (v=11) no topo tem de ser exatamente 0
        mao_4_ases = ("AC", "AE", "AO", "AP", "7C", "KC", "4C", "3O", "2E", "5P")
        feats, p_v = extrair_features(
            mao_4_ases, 78.0, posicao=2,
            historico=(("A", None), ("B", 55)), eu="C",
        )
        self.assertEqual(len(feats), N_FEATURES)
        self.assertEqual(len(p_v), 6)
        self.assertAlmostEqual(sum(p_v), 1.0, places=12)
        self.assertEqual(p_v[5], 0.0)       # 0 Ases restantes nas 30 cartas
        self.assertAlmostEqual(p_v[4], 3.0 / 30.0, places=12)  # 3 setes restantes
        self.assertEqual(feats[8], 1.0)     # posicao=2 -> 2/2 = 1.0
        self.assertEqual(feats[9], 0.5)     # 1 rival passou antes da abertura ("A") -> 1/2
        self.assertEqual(feats[10], 1.0)    # disputada ("B" licitou 55)
        self.assertAlmostEqual(feats[11], (55.0 - 45.0) / 30.0, places=12)

    def test_modelo_tv_convolucao_analitica_exata(self):
        from dag_equilibrio import venceu_contrato
        from modelo_tv import VALORES_TOPO, distribuicao_normal_discreta, prob_cumprir_de_tv

        p_v = (15 / 30, 3 / 30, 3 / 30, 3 / 30, 3 / 30, 3 / 30)
        # Casos fronteira degenerados
        for b in (45, 65, 105):
            pt_bull = [0.0] * 121
            pt_bull[b] = 1.0
            self.assertAlmostEqual(prob_cumprir_de_tv(pt_bull, p_v, b), 1.0, places=12)

            pt_m11 = [0.0] * 121
            pt_m11[b - 11] = 1.0
            self.assertAlmostEqual(prob_cumprir_de_tv(pt_m11, p_v, b), p_v[5], places=12)

            pt_m12 = [0.0] * 121
            pt_m12[b - 12] = 1.0
            self.assertAlmostEqual(prob_cumprir_de_tv(pt_m12, p_v, b), 0.0, places=12)

            pt_p1 = [0.0] * 121
            pt_p1[b + 1] = 1.0
            self.assertAlmostEqual(prob_cumprir_de_tv(pt_p1, p_v, b), p_v[0], places=12)

            pt_p10 = [0.0] * 121
            pt_p10[b + 10] = 1.0
            self.assertAlmostEqual(prob_cumprir_de_tv(pt_p10, p_v, b), 1.0 - p_v[5], places=12)

            if b + 11 <= 120:
                pt_p11 = [0.0] * 121
                pt_p11[b + 11] = 1.0
                self.assertAlmostEqual(prob_cumprir_de_tv(pt_p11, p_v, b), 1.0, places=12)

        # Verificação exata contra força bruta em distribuição suave N(62, 16^2)
        p_t = distribuicao_normal_discreta(62.0, 16.0)
        self.assertAlmostEqual(sum(p_t), 1.0, places=12)
        for b in (45, 55, 65, 85, 110, 115):
            bruta = sum(
                p_t[t] * p_v[i]
                for t in range(121)
                for i, v in enumerate(VALORES_TOPO)
                if venceu_contrato(b, t, v)
            )
            self.assertAlmostEqual(prob_cumprir_de_tv(p_t, p_v, b), bruta, places=12)

    def test_agentes_dag_e_hap2_jogaveis_e_privacidade(self):
        import json
        from dag_equilibrio import AgenteDAG
        from modelo_tv import AgenteHAP2Base, AgenteHAP2DAG

        p_dag = ROOT / "modelos" / "modelo_dag_maior.json"
        p_tv = ROOT / "modelos" / "modelo_tv_hap2.json"
        p_base = ROOT / "modelos" / "modelo_licitacao.json"
        if not (p_dag.exists() and p_tv.exists() and p_base.exists()):
            self.skipTest("Modelos da Fase 1 não presentes em modelos/")

        d_dag = json.loads(p_dag.read_text(encoding="utf-8"))
        d_tv = json.loads(p_tv.read_text(encoding="utf-8"))
        d_base = json.loads(p_base.read_text(encoding="utf-8"))
        ag_dag = AgenteDAG(d_dag)
        ag_p2_dag = AgenteHAP2DAG(d_tv, d_dag)
        ag_p2 = AgenteHAP2Base(d_tv, d_base, desempate="maior", soma_constante=True)

        vistas_capturadas = []

        def envolucro(ag):
            def fn(vista):
                vistas_capturadas.append(vista)
                return ag.decidir(vista)
            return fn

        pols = {"DAG": envolucro(ag_dag), "P2D": envolucro(ag_p2_dag), "P2": envolucro(ag_p2)}
        vencedores, rondas = s.partida(999, 1, dict(A="DAG", B="P2D", C="P2"),
                                       politicas=pols, desempate="maior")
        self.assertTrue(vencedores)
        self.assertGreater(len(rondas), 0)
        self.assertGreater(len(vistas_capturadas), 0)
        for v in vistas_capturadas:
            self.assertEqual(len(v.mao), 10)
            self.assertIn(v.posicao, (0, 1, 2))
            self.assertFalse(any(hasattr(v, attr) for attr in ("monte", "maos", "notas", "teto", "chave")))

    def test_vista_publica_fase2_e_privacidade(self):
        pts = dict(A=4, B=8, C=9)
        with patch.object(s, "jogar", wraps=s.jogar) as observado:
            d = s.ronda("42/7/3", "B", pts, dict.fromkeys("ABC", "HA"), desempate="maior")
        self.assertEqual(observado.call_count, 30)
        leilao_esperado = tuple((h["jogador"], h["aposta"]) for h in d["leilao"])
        for chamada in observado.call_args_list:
            v = chamada.args[0]
            self.assertEqual(v.pontos, (4, 8, 9))
            self.assertEqual(v.desempate, "maior")
            self.assertEqual(v.leilao, leilao_esperado)
            self.assertEqual(v.trocas, len(d["descarte"]))
            self.assertFalse(
                any(hasattr(v, attr) for attr in ("monte", "maos", "notas", "teto", "chave", "recebidas"))
            )

    def test_politicas_jogo_hooks_e_validacao(self):
        vistas_tr = []
        vistas_ds = []
        vistas_jg = []

        class HookEspelho:
            def escolher_trunfo(self, vt):
                vistas_tr.append(vt)
                return s.escolher_trunfo(vt.mao)

            def escolher_descartes(self, vt):
                vistas_ds.append(vt)
                return s.escolher_descartes(vt.mao, vt.tr)

            def jogar(self, v):
                vistas_jg.append(v)
                return s.jogar(v)

        base = s.simular(4, 99, ["HA-B", "HA-B", "HA-B"], desempate="maior")
        com_hook = s.simular(
            4, 99, ["HA-B", "HA-B", "HA-B"],
            desempate="maior", politicas_jogo={"HA-B": HookEspelho()},
        )
        self.assertEqual(base, com_hook)
        self.assertGreater(len(vistas_tr), 0)
        self.assertEqual(len(vistas_tr), len(vistas_ds))
        self.assertGreater(len(vistas_jg), 0)
        for vt in vistas_tr + vistas_ds:
            self.assertEqual(vt.desempate, "maior")
            self.assertEqual(len(vt.mao), 10)
            self.assertFalse(any(hasattr(vt, a) for a in ("monte", "maos", "notas", "teto", "chave")))

        # Descarte ilegal (carta que não está na mão) deve ser rejeitado
        hook_ilegal = {"HA-B": {"escolher_descartes": lambda vt: ("XX",)}}
        with self.assertRaises(ValueError):
            s.ronda("42/1/1", "C", self.zero, dict.fromkeys("ABC", "HA-B"), politicas_jogo=hook_ilegal)

    def test_exportar_web_sincronizado(self):
        import exportar_web as ew

        if not ew.DESTINO_WEB.exists():
            self.skipTest("models-data.js não presente")
        bundle = ew.construir_bundle()
        self.assertEqual(set(bundle.keys()), {"dag_todos", "dag_maior", "tv"})
        self.assertEqual(ew.ler_bundle_js(), bundle)

    def test_pimc_amostrador_respeita_falhas(self):
        import pimc

        incertas = tuple(c for c in s.BARALHO if c not in ("AC", "7C", "2C", "3C", "4C", "5C"))
        falhas = ({"C", "E"}, {"O"}, set())
        rng = random.Random(1234)
        for _ in range(150):
            m1, m2, fora = pimc.amostrar_mundo(incertas, falhas, 2, (5, 5, 5), rng)
            self.assertEqual(len(m1), 5)
            self.assertEqual(len(m2), 5)
            self.assertEqual(len(m1) + len(m2) + len(fora), len(incertas))
            self.assertEqual(set(m1) | set(m2) | set(fora), set(incertas))
            self.assertFalse(any(c[1] in falhas[0] for c in m1))
            self.assertFalse(any(c[1] in falhas[1] for c in m2))

    def test_pimc_alpha_beta_igual_forca_bruta(self):
        import pimc

        def bruto(maos, j_idx, a_idx, tr, mesa, t_atual, eh_max, p_win_tab):
            if not maos[0] and not maos[1] and not maos[2]:
                return p_win_tab[t_atual]
            ns = mesa[0][1][1] if mesa else None
            ops = pimc._legais_lista(maos[j_idx], ns)
            vals = []
            for c in ops:
                nm = tuple(x for x in maos[j_idx] if x != c)
                novas = tuple(nm if k == j_idx else maos[k] for k in range(3))
                if len(mesa) == 2:
                    v = pimc._ganhar_vaza_idx(mesa[0], mesa[1], (j_idx, c), tr)
                    tp = t_atual + (sum(s.VALOR[x[0]] for _, x in mesa) + s.VALOR[c[0]] if v == a_idx else 0)
                    vals.append(bruto(novas, v, a_idx, tr, (), tp, eh_max, p_win_tab))
                else:
                    vals.append(bruto(novas, (j_idx + 1) % 3, a_idx, tr, mesa + ((j_idx, c),), t_atual, eh_max, p_win_tab))
            return max(vals) if eh_max[j_idx] else min(vals)

        rng = random.Random(77)
        for _ in range(12):
            bar = list(s.BARALHO)
            rng.shuffle(bar)
            maos = (tuple(sorted(bar[:3])), tuple(sorted(bar[3:6])), tuple(sorted(bar[6:9])))
            monte = bar[9:16]
            p_win = pimc.tabela_prob_sucesso_monte(65, tuple((s.VALOR[c[0]], 1.0) for c in monte))
            eh_max = (True, rng.choice([True, False]), False)
            t0 = rng.randint(45, 72)
            v_bruto = bruto(maos, 0, 0, "C", (), t0, eh_max, p_win)
            v_ab = pimc._resolver_exato_2colig(maos, 0, 0, "C", (), t0, eh_max, p_win, {}, -1.0, 2.0)
            self.assertAlmostEqual(v_ab, v_bruto, places=12)

    def test_pimc_bullseye_exato_e_dilema_489(self):
        import json
        import pimc

        p_dag_m = ROOT / "modelos" / "modelo_dag_maior.json"
        p_dag_t = ROOT / "modelos" / "modelo_dag_todos.json"
        if not (p_dag_m.exists() and p_dag_t.exists()):
            self.skipTest("Modelos DAG não presentes")

        # 1) Bullseye deliberado: 9.ª vaza, A (apostador, aposta=65, t=61) tem ("4C", "KC") com mesa B:2C, C:3C.
        # Restam apenas cartas altas (Ases/7s) e cartas de 0 pts nas 6 cartas em falta.
        # - Jogar 4C -> A ganha 0 pts (t=61), sai na 10.ª vaza com KC (+4) -> t=65 (Bullseye 100% se ninguém tiver maior)
        # Melhor ainda: A (apostador, aposta=65, t=55) tem ("3C", "7C"), tr="P", mesa B:2C, C:4C.
        # 8 vazas feitas com todas as cartas baixas de O/E/P + 5C/6C/QC/JC/KC já vistas; restam só Ases e 7s fora!
        # Na 9.ª vaza, A joga 7C (+10 -> t=65) ou 3C (+0 -> t=55); como só há Ases/7s fora, 10.ª vaza dá 0 se A perder!
        # Teste 100% exato de Bullseye no solver exato de 2 vazas:
        # Mãos: A=("7C", "2E"), B=("AE", "3C"), C=("7E", "4C"), tr="P", aposta=65, t=55, monte=("AO", "7O", "AP", "7P").
        # - Se A joga 7C na 1.ª vaza (ganha 10 -> t=65), depois joga 2E (perde para AE) -> t_final = 65 -> BULLSEYE (p=1.0)!
        # - Se A joga 2E primeiro (perde para AE), B devolve 3C, A ganha 7C (+10 -> t=65) -> também 65.
        # Para diferenciar: A=("KC", "AC"), B=("2C", "2E"), C=("3C", "3E"), tr="P", aposta=65, t=61, monte=("AO", "7O", "AP", "7P").
        # Mesa atual: B jogou 2C, C jogou 3C; A joga KC -> t=65, depois perde ou ganha 2.ª vaza?
        # Se A=("KC", "2E"), B=("2C", "AE"), C=("3C", "7E") com mesa=(B:2C, C:3C) e A escolhe entre KC e 7C (t=61, aposta=65):
        # A=("KC", "7C"), mesa=(B:2C, C:3C), t=61, aposta=65, resto só trunfos altos na defesa + Ases no monte:
        # - KC ganha +4 -> t=65, depois 7C é cortado por trunfo na 10.ª vaza -> t_final=65 (BULLSEYE, p=1.0)!
        # - 7C ganha +10 -> t=71, depois KC é cortado -> t_final=71 (Unlucky contra monte só de Ases/7s -> p=0.0)!
        dag_m = json.loads(p_dag_m.read_text(encoding="utf-8"))
        ag_m = pimc.AgentePIMC(dag_m, desempate="maior", k_fim=20, seed=11)
        p_win_unlucky = pimc.tabela_prob_sucesso_monte(65, ((11, 1.0), (11, 1.0), (10, 1.0), (10, 1.0)))
        # Verificar no solver exato: KC dá 1.0 (Bullseye!), 7C dá 0.0 (Unlucky afunda 71-10=61 < 65!)
        val_kc = pimc._resolver_exato_2colig(
            (("7C",), ("AP",), ("7P",)), 0, 0, "P", (), 65,
            (True, False, False), p_win_unlucky, {}, -1.0, 2.0,
        )
        val_7c = pimc._resolver_exato_2colig(
            (("KC",), ("AP",), ("7P",)), 0, 0, "P", (), 71,
            (True, False, False), p_win_unlucky, {}, -1.0, 2.0,
        )
        self.assertAlmostEqual(val_kc, 1.0, places=12)
        self.assertAlmostEqual(val_7c, 0.0, places=12)

        # 2) Dilema defensivo 4-8-9 (maior vs todos):
        # Marcador (4, 8, 9), A apostou 55 (r=2). Se A perde -> (4, 10, 11): B perde em `maior` (0.0) e empata em `todos` (0.5)!
        jogadas_24 = tuple(
            (s.JOGADORES[i % 3], c)
            for i, c in enumerate((
                "2O", "3O", "4O", "5O", "6O", "QO", "JO", "KO",
                "2E", "3E", "4E", "5E", "6E", "QE", "JE", "KE",
                "2P", "3P", "4P", "5P", "6P", "QP", "JP", "KP",
            ))
        )
        v_489_maior = s.Vista(
            "B", ("7C", "3C"), "A", 55, "P",
            mesa=(("A", "AC"), ("C", "2C")),
            jogadas=jogadas_24,
            total=34, descartes=(), pontos=(4, 8, 9), desempate="maior",
        )
        v_489_todos = s.Vista(
            "B", ("7C", "3C"), "A", 55, "P",
            mesa=(("A", "AC"), ("C", "2C")),
            jogadas=jogadas_24,
            total=34, descartes=(), pontos=(4, 8, 9), desempate="todos",
        )
        dag_t = json.loads(p_dag_t.read_text(encoding="utf-8"))
        ag_t = pimc.AgentePIMC(dag_t, desempate="todos", k_fim=24, seed=11)
        c_maior, _ = ag_m.jogar(v_489_maior)
        c_todos, _ = ag_t.jogar(v_489_todos)
        # Em `maior`, B alimenta A com 7C para impedir C de chegar a 11; em `todos`, B poupa 7C (joga 3C) para afundar A!
        self.assertEqual(c_maior, "7C")
        self.assertEqual(c_todos, "3C")

    def test_pimc_partida_completa_e_determinismo(self):
        import json
        import pimc

        p_dag = ROOT / "modelos" / "modelo_dag_maior.json"
        if not p_dag.exists():
            self.skipTest("Modelo DAG não presente")
        dag = json.loads(p_dag.read_text(encoding="utf-8"))
        ag1 = pimc.AgentePIMC(dag, desempate="maior", k_vaza=6, k_fim=8, k_troca=6,
                              profundidade_exata=3, profundidade_rollout=1, seed=2050)
        ag2 = pimc.AgentePIMC(dag, desempate="maior", k_vaza=6, k_fim=8, k_troca=6,
                              profundidade_exata=3, profundidade_rollout=1, seed=2050)
        r1 = s.simular(2, 501, ["HA-B", "HA-B", "HA-B"], desempate="maior", politicas_jogo={"HA-B": ag1})
        r2 = s.simular(2, 501, ["HA-B", "HA-B", "HA-B"], desempate="maior", politicas_jogo={"HA-B": ag2})
        self.assertEqual(r1, r2)

    def test_regras_jogo_eixos_r1_a_r6(self):
        import regras as rg

        # R1: prolongamento continua em empate exato >= meta, termina em vantagem estrita
        r_prol = rg.RegrasJogo(nome="prol", desempate="prolongamento")
        self.assertEqual(rg.vencedores_regra(dict(A=4, B=10, C=10), r_prol), "")
        self.assertEqual(rg.vencedores_regra(dict(A=4, B=10, C=11), r_prol), "C")
        self.assertIsNone(rg.pagamento_terminal_regra((4, 10, 10), r_prol))
        self.assertEqual(rg.pagamento_terminal_regra((4, 10, 11), r_prol), (0.0, 0.0, 1.0))

        # R2: defesa amortecida, mérito defensivo, Bullseye +1 e De Mão +1
        for modo, esp_m, esp_o in (
            ("igual", 4, 4), ("menos1", 3, 3), ("metade", 2, 2),
            ("teto2", 2, 2), ("fixo1", 1, 1), ("merito0", 4, 3), ("merito1", 4, 3),
        ):
            rr = rg.RegrasJogo(defesa_premio=modo, bonus_bullseye=1, bonus_de_mao=1)
            self.assertEqual(rg.premios_ronda(75, rr, bullseye=False, de_mao=False), (4, esp_m, esp_o))
            self.assertEqual(rg.premios_ronda(75, rr, bullseye=True, de_mao=True), (6, esp_m, esp_o))
        self.assertEqual(rg.premios_ronda(45, rg.RegrasJogo(defesa_premio="merito0")), (1, 1, 0))
        self.assertEqual(rg.premios_ronda(45, rg.RegrasJogo(defesa_premio="merito1")), (1, 1, 1))
        # Morte súbita quebra empates no topo dando pontos só ao defensor MVP
        r_ms = rg.RegrasJogo(nome="ms", desempate="morte_subita")
        pts_ms = rg.marcar_regra(dict(A=6, B=10, C=10), "A", 45, False, r_ms, mvp_def="B", em_morte_subita=True)
        self.assertEqual(pts_ms, dict(A=6, B=11, C=10))
        self.assertEqual(rg.vencedores_regra(pts_ms, r_ms), "B")

        # R3: Unlucky Card (teto5, metade, nao_trunfo, sem_unlucky) mantendo Lucky integral
        r_t5 = rg.RegrasJogo(unlucky_modo="teto5")
        self.assertEqual(rg.resolver_regra(65, 70, "AO", "C", r_t5), ("Unlucky", 65, True))  # 70 - min(11,5) = 65
        self.assertEqual(rg.resolver_regra(65, 54, "AO", "C", r_t5), ("Lucky", 65, True))    # Lucky intacta (+11)
        r_nt = rg.RegrasJogo(unlucky_modo="nao_trunfo")
        self.assertEqual(rg.resolver_regra(65, 66, "AC", "C", r_nt), ("Unlucky", 66, True))  # trunfo não subtrai
        self.assertEqual(rg.resolver_regra(65, 66, "AO", "C", r_nt), ("Unlucky", 55, False)) # não-trunfo subtrai
        r_su = rg.RegrasJogo(unlucky_modo="sem_unlucky")
        self.assertEqual(rg.resolver_regra(65, 66, "AO", "C", r_su), ("Unlucky", 66, True))

        # R4/R5/R6: partidas completas sob REGRAS_APP_V29, troca_antes e acumula
        for reg in (
            rg.REGRAS_V1_MAIOR,
            rg.REGRAS_APP_V29,
            rg.RegrasJogo(nome="v4a", ordem_troca="troca_antes", min_aposta=50),
            rg.RegrasJogo(nome="v5b", todos_passam="acumula", desempate="prolongamento"),
        ):
            vs, rs = rg.partida_regras(321, 1, dict.fromkeys("ABC", "HA-B"), reg)
            self.assertTrue(vs)
            self.assertGreater(len(rs), 0)
            if reg.desempate == "prolongamento":
                self.assertEqual(len(vs), 1)


if __name__ == "__main__":
    unittest.main()
