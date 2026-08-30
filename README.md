# Consistent Hashing — migração real entre Postgres

Demonstração didática de consistent hashing com dados reais em quatro instâncias Postgres (Docker). A migração move **apenas as chaves cujo dono mudou**, usando range queries no índice `key_hash` — sem varrer a tabela inteira.

## Resultados medidos (100.000 chaves, seed fixo)

```
estratégia              chaves movidas    %
──────────────────────  ────────────────  ─────
modulo (hash % N)                75017   75.0%
anel (150 vnodes)                21862   21.9%
```

Ao adicionar `pg-d` ao anel com 3 nós ativos, o `plan-add` previu **21.862 chaves** em 150 arcos; o `add-node` moveu exatamente **21.862** (21,86% do total). O `verify` confirmou 100.000 chaves, todas no nó correto, sem duplicatas.

### Distribuição de carga (4 nós, 100.000 chaves)

| vnodes/nó | desvio máximo vs média |
|-----------|------------------------|
| 1         | 75,50%                 |
| 10        | 33,51%                 |
| 150       | 12,55%                 |

Com 1 vnode por nó a carga fica visivelmente desbalanceada; com 150 vnodes o desvio cai para ~12%.

---

## O anel antes e depois de adicionar pg-d

Cada nó tem 150 virtual nodes (vnodes) espalhados pelo anel de hash de 63 bits. Cada vnode “corta” um arco; as chaves cujo hash cai dentro do arco pertencem àquele nó.

```
ANTES (3 nós, 450 vnodes no anel)
0 ────A────── B ──── C ────A──── B ── C ────A── B ── C ──────────── MAX
      └─ arco ─┘     └ arco ┘      └──── arco ────┘

DEPOIS (4 nós, 600 vnodes — pg-d entra e assume ~25% dos arcos)
0 ──A── D ── B ─ D ── C ── D ── A ─ B ─ D ─ C ── A ─ B ─ D ── C ── MAX
      ↑       ↑       ↑
   novos arcos de pg-d (150 no total), cada um roubando uma fatia do dono anterior
```

Com `hash(key) % N`, adicionar o 4º nó remapeia ~75% das chaves. Com o anel, pg-d assume apenas os arcos dos seus 150 vnodes — ~25% das chaves, proporcional à fatia do anel.

---

## Trade-off dos virtual nodes

| | Poucos vnodes (ex.: 1) | Muitos vnodes (ex.: 150) |
|---|---|---|
| Distribuição | Desbalanceada (até 75% de desvio) | Uniforme (~12% de desvio) |
| Migração | Poucos ranges grandes | Muitos ranges pequenos (150 arcos) |
| plan-add | Legível | Agregado por nó de origem (`--verbose` para detalhe) |

Mais vnodes = melhor balanceamento, porém migração fragmentada em dezenas/centenas de queries por range em vez de um bloco contíguo.

---

## Passo a passo

```bash
# 1. Subir Postgres (4 instâncias, portas 5433–5436)
docker compose up -d

# 2. Instalar dependência
npm install

# 3. Popular 100k chaves (anel inicial: pg-a, pg-b, pg-c)
npm run cli -- seed --count 100000

# 4. Ver distribuição
npm run cli -- stats

# 5. Planejar entrada de pg-d (agregado por nó de origem)
npm run cli -- plan-add pg-d

# 6. Executar migração
npm run cli -- add-node pg-d

# 7. Conferir nova distribuição
npm run cli -- stats

# 8. Validar integridade
npm run cli -- verify

# Benchmarks (sem Postgres, seed fixo)
npm run bench -- rebalance
npm run bench -- distribution

# Testes
npm test
```

Exemplo de saída do `plan-add` (100k chaves já seedadas):

```
Plan: add pg-d (150 arcs, 21862 keys to move)

  pg-a → 3715 keys in 32 arcs
  pg-b → 7908 keys in 54 arcs
  pg-c → 10239 keys in 64 arcs
```

---

## Estado do anel (`ring-state.json`)

Cada comando CLI é um processo novo. A lista de nós ativos persiste em `ring-state.json` na raiz do projeto:

```json
{
  "nodes": ["pg-a", "pg-b", "pg-c", "pg-d"],
  "vnodeCount": 150
}
```

`add-node` e `remove-node` reescrevem esse arquivo. **Em produção**, esse estado viveria em etcd, ZooKeeper ou gossip entre os nós — não num arquivo local.

---

## Como a migração barata funciona

O schema inclui `key_hash` (hash de 63 bits da chave) com índice B-tree:

```sql
CREATE INDEX idx_kv_hash ON kv (key_hash);
```

Para cada arco `(início, fim]` que o nó novo assume:

1. Descobre o dono atual no anel **sem** o nó novo.
2. Busca no Postgres: `WHERE key_hash > $1 AND key_hash <= $2` (ou `OR` se o arco cruza o zero).
3. Copia em lotes com `INSERT … ON CONFLICT DO NOTHING`.
4. Só então deleta na origem.

Nunca `SELECT *` com recálculo de hash em memória — o índice em `key_hash` é o ponto do projeto.

---

## Comandos CLI

| Comando | Descrição |
|---------|-----------|
| `seed --count N` | Popula chaves determinísticas (`user:000001…`) |
| `get <key>` | Mostra hash, vnode e nó responsável |
| `put <key> <value>` | Escreve no nó que o anel indica |
| `stats` | Contagem por nó e desvio do ideal |
| `plan-add <node>` | Plano de migração (agregado; `--verbose` para ranges) |
| `add-node <node>` | Executa migração e atualiza `ring-state.json` |
| `plan-remove <node>` | Plano de remoção |
| `remove-node <node>` | Migra chaves para os vizinhos e remove do anel |
| `verify` | Confere que toda chave está no nó correto |

---

## O que falta para produção

- **Dual-read durante a janela de migração** — clientes precisam ler do nó antigo e do novo até a migração terminar, senão veem 404 temporários.
- **Replicação / quorum** — aqui cada nó é fonte única; em produção cada shard teria réplicas e eleição de líder.
- **Falha no meio da migração** — `ON CONFLICT DO NOTHING` + delete só após insert confirmado torna a migração retomável, mas um nó que morre exige detecção, reroute e possivelmente replay dos arcos pendentes.
- **Estado do anel distribuído** — `ring-state.json` é local; produção usa coordenação entre nós.
- **Remoção de nó com dados ainda chegando** — precisa drenar writes antes de migrar.

---

## Estrutura do código

```
ring/       anel, vnodes, lookup (binary search), arcos
store/      pools pg, CRUD, range scan por key_hash
migrate/    plan-add / execute, verify
cli/        comandos
bench/      modulo vs anel, distribuição de carga
testdata/   gerador determinístico de chaves
test/       unitários (anel) + integração (Docker, prefixo test:)
```

## Requisitos

- Node.js 20+
- Docker Desktop (para Postgres)
- Dependência de produção: `pg` (node-postgres)
