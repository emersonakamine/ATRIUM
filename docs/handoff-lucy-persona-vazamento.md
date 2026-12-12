# 📄 DOCUMENTO DE HANDOFF — Vazamento de persona entre CTRLEventos ↔ Lucy

**De:** Coder do CTRLEventos (app BP Eventos)
**Para:** Coder da Lucy (`lucy_v2`)
**Data:** 12/12/2026
**Assunto:** O concierge do nosso app está poluindo a conversa pessoal do Emerson no Telegram da Lucy
**Regra acordada:** cada lado conserta apenas o próprio projeto

---

## 1. Resumo (2 minutos de leitura)

Nosso app usa a API da Lucy (`POST /api/chat`) para o concierge de WhatsApp. **Não mandamos o campo `session`**, então a Lucy grava tudo no `chat_id` do Emerson (`616808360` = conversa do Telegram dele). Resultado: a persona do "Lúcio" (criada em 08/12) entrou no histórico, na memória e no refine da Lucy — e ela começou a responder o Emerson no Telegram igualzinho o Lúcio.

A Lucy **já tem** o mecanismo de higiene (`ChatRequest.session`, comentário: *"`test` = NUNCA polui a conversa do Emerson"*) — só não recebia `session` da nossa chamada.

## 2. Evidências (tudo verificado em 12/12/2026)

| Onde | O que |
|---|---|
| `lucy_v2/app/gateway/web_api.py:526` | `chat_id = TEST_CHAT_ID if session=="test" else ADMIN_USER_ID` — sem `session`, cai no chat do Emerson |
| `CTRLEventos/server/ai-provider.ts:132-138` | `POST /api/chat` com body **só** `{message}` — sem `session` |
| `lucy.db` → `messages` | **14 mensagens** da persona (`PERSONALIDADE E TOM… Lúcio`) no chat `616808360`, entre **08/12 23:38** e **11/12 01:53** (ids ~10358–10400). Total "concierge virtual" = 21 (inclui personas anteriores: "Concierge BP" etc.) |
| `lucy.db` → `memories` | fato id **2995** (11/12 09:13): *"O usuário possui um aplicativo chamado Eventos que possui um concierge com a persona do Lúcio"* — benigno, mas é lixo da contaminação |
| `data/lucy_harness/refine_journal.jsonl` | **13 entradas** com o texto integral da persona (mtime 10/12 22:54) |
| `data/lucy_harness/soup/training_data.jsonl` | 6 matches "Lúcio", **mas mtime 12/09 (setembro)** — provavelmente não é desta persona; **não mexer sem checar**; checkpoints LoRA são de 13/09 (anteriores à contaminação — pesos limpos) |
| `data/self/session_memory.json` | tinha "BUSCA COMPLETA… FATOS APRENDIDOS (15)" — TTL 24h, **já expirou** |
| Prova de que ela notou | `messages` id **10431** (11/12 09:13): *"eu tinha a persona do Lúcio no contexto, mas ela não é minha"* |

## 3. Causa raiz

```
WhatsApp do convidado → webhook CTRLEventos → buildConciergeSystemPrompt (persona Lúcio)
  → chatLucy(): POST /api/chat { message: "…persona do Lúcio…" }   ← SEM session
  → web_api.py:526 → chat_id = ADMIN (616808360)  ← MESMO chat do Telegram
  → save_user_message + extract_and_save_learnings + refine  ← contaminação
```

**É contínua:** enquanto a chamada não vier com `session`, cada mensagem de WhatsApp re-polui o chat do Emerson.

## 4. Divisão de responsabilidades

### ✅ Lado CTRLEventos (nós fazemos — já reservado)
1. Passar a enviar o campo `session` em **todo** `POST /api/chat` (valor a combinar — ver §5)
2. Não alterar mais nada do lado de lá
3. Teste nosso: E2E do webhook confirmando que o count de messages no chat `616808360` **não aumenta**

### ✅ Lado Lucy (só vocês mexem)
1. **Decidir/Implementar o roteamento de `session` da integração** (§5 — 2 opções)
2. **Limpar a contaminação existente** (§6 — lista exata com IDs)
3. Opcional (hardening): `extract_and_save_learnings` ignorar mensagens que parecem system prompt (começam com "Você é o…") — assim integrações futuras não ensinam "fatos" falsos

## 5. Contrato proposto — escolher UMA opção

| | Opção A (recomendada) | Opção B |
|---|---|---|
| **O que** | Nós mandamos `session: "ctrleventos"`; vocês mapeiam p/ chat_id dedicado (ex.: `999998`) em `web_api.py:526` | Vocês roteiam pela chave `X-Client-API-Key` (a nossa `EVT-9oq…` é exclusiva do CTRLEventos) para um chat_id dedicado — nós não mudamos nada |
| **Mudança de código** | 1 linha de vocês + algumas linhas nossas | Só de vocês |
| **Risco** | — | integração futura com outra key repete o problema |

**Nosso favorito: Opção A** (explícita, nome próprio, escala pra futuras integrações). Respondam com a opção escolhida e o `chat_id` a usar.

## 6. Limpeza da contaminação existente (só dados, lado Lucy)

> Sugerimos backup antes: `lucy.db` → `backups/lucy_backup_pre_handoff_YYYYMMDD.db`

1. **`messages`** — apagar as linhas do chat `616808360` com `content LIKE '%PERSONALIDADE E TOM%'` (**14 linhas**) e, se quiserem completude, as demais de personas de integração (`%concierge virtual%`, total 21). *Obs: a janela de contexto é 24h — já expiraram do contexto ativo; limpeza é higiene de histórico.*
2. **`memories`** — id **2995** (opcional; o fato é verdadeiro e inofensivo — podem manter)
3. **`refine_journal.jsonl`** — remover as **13 entradas** com a persona (backup do arquivo)
4. **NÃO tocar:** checkpoints LoRA (`checkpoint-*`, `lucy_lora`, de 13/09) e `training_data.jsonl` (de 12/09) — anteriores à contaminação
5. `session_memory.json` — já expirou (TTL 24h), nada a fazer

## 7. Critérios de aceite

- [ ] `SELECT COUNT(*) FROM messages WHERE chat_id=616808360 AND content LIKE '%PERSONALIDADE E TOM%'` = **0**
- [ ] Contagem total de messages do chat **não aumenta** após 10 mensagens de teste via webhook do app
- [ ] `refine_journal.jsonl` sem entradas da persona
- [ ] Telegram do Emerson: respostas de volta ao tom normal da Lucy

## 8. Canais / contato

- Repo do app: `github.com/emersonakamine/ATRIUM` (branch principal)
- Instância Evolution (nosso WhatsApp): `bp-eventos` — não relevante pra vocês
- Chave da nossa integração: `X-Client-API-Key: EVT-9oq…` (a que já usamos hoje)
- Duvidas de contexto: Emerson consegue repassar os prints da conversa em que a Lucy comentou o vazamento (11/12)

---

**Resumo de uma linha pro coder da Lucy:** *"Vocês só precisam (1) decidir como rotear a session/chave da nossa integração pra um chat dedicado e (2) apagar 14 mensagens + 13 entradas de refine da persona; nós fazemos o resto do nosso lado."*
