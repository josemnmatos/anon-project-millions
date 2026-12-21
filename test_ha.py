"""Executar com python -m unittest -v."""
import random
import unittest
from unittest.mock import patch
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


if __name__ == "__main__":
    unittest.main()
