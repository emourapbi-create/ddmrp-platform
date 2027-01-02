# Plataforma DDMRP

Motor de cálculo DDMRP construído do zero, com piloto na Bruning.

## Estrutura
- `src/engine/` — motor puro em TypeScript (sem dependência de interface). Roda no navegador (artefato do piloto) e depois num servidor.
- `scripts/parity.ts` — compara o motor com `4.Relatorios Python/parametros.xlsx` do modelo atual.
- `test/` — testes unitários (vitest).

## Regras implementadas (validadas em 09/12/2026, 4.492 itens)
| Etapa | Regra |
| --- | --- |
| DLT | LT FAB + LT NEST + LT TERC + Ciclo DDMRP + TEM + PEP + LT PMP |
| ADU | (média carteira + média consumo) × DAF |
| Variabilidade | CV do consumo real diário, 90 dias corridos, zeros incluídos (ver abaixo); L se < VAR LIM INF, H se > VAR LIM SUP, senão M; ADU = 0 → M |
| Lead time | S se DLT ≤ DLT LIM INF, L se DLT > DLT LIM SUP, senão M |
| Zonas | Y = ADU×DLT; R1 = Y×fator LT; R2 = R1×fator var; G = máx(MOQ, ADU×ciclo desejado, R1), 0 sem ADU |
| Fluxo líquido | estoque + NIPs |
| NIP | 0 se TOG = 0 ou FL > TOY; senão round(TOG − FL) (negativo = excesso) |

## Demanda e ADU (piloto)
- Demanda diária = carteira (demanda.xlsx, Quantidade pendente por Data de remessa) + explosão pela estrutura.xlsx. A Quantidade Unitária do SAP já vem acumulada por unidade do produto de topo.
- ADU = demanda dos próximos N dias / N, pulando os dias bloqueados de calendario.xlsx. N e o tipo de dia (corrido/útil) são parâmetros por item, espelhados de ajustes.xlsx; sem cadastro, N = 30 e matéria-prima em dias corridos, demais em úteis.
- DAF por item, vigente na data (daf.xlsx). ADU ajustado = ADU × DAF. Desvio = desvio-padrão populacional dos 30 dias.
- Reservas não entram.
- `scripts/from-sap.ts` roda isso nos XLSX do SAP e compara com o modelo antigo.

## Posição (piloto)
- Estoque = Utilização livre + Controle de qualidade, só linhas com depósito, menos a quantidade em kanban do Lift (kanban lift.xlsx), mínimo zero.
- Ordens abertas = apenas NIPs (nips.XLSX). OPs e OCs ficam fora por ora.
- Fluxo líquido = estoque + NIPs. A carteira não é descontada (do dia nem em atraso); ela serve só para o ADU.

## Fora do escopo por enquanto
- Demanda de pico (picos qualificados) não entra no fluxo líquido.
- Itens com planejamento PMP não são calculados.

## Execução de ponta a ponta
- `src/pipeline/loaders.ts` lê os XLSX (SAP e manuais) e valida as colunas; roda no Node e no navegador.
- `src/pipeline/run.ts` (`runPilot`) monta o mestre do item (cadastro + ajustes, só CALCULAR ITEM = DDMRP), a demanda, a posição e o buffer.
- Tipo de material: ZFE → produto pronto; ZHA + F → terceirizado; ZHA demais → manufaturado; ZHI → consumível; ZRO → matéria-prima.
- `npx tsx scripts/run.ts <pasta-do-dia> <AAAA-MM-DD> [saida.xlsx]` roda tudo e compara com parametros.xlsx.

## Artefato do piloto
- `web/page.html` + `src/web/worker.ts` → `npm run build:web` gera `dist/ddmrp-piloto.html` (arquivo único, motor num Web Worker).
- A página lê a pasta do dia no navegador (nada sai do computador), mostra o planejamento por prioridade e baixa o TXT de carga e o resultado em XLSX.
- Data de entrega = DLT-ésimo dia do horizonte do item (parte inteira do DLT, pula bloqueados; úteis se o item é UTIL). Com o ADU antigo, o TXT sai idêntico ao CARGA_SAP_PYTHON de 09/12.

## Aplicação do planejador
- `src/app/` — aplicação da equipe (Preact): `model.ts` (linha do item, decisões, carga SAP só com aprovadas, alertas de estoque), `store.ts` (banco do artefato ou só na aba), `worker.ts` (motor no navegador) e `ui/` (telas).
- Telas: Planejamento (fila de ordens por prioridade; aprovar, ajustar ou recusar com motivo, em lote ou na ficha), Execução (estoque físico dentro ou abaixo do vermelho), Histórico (rodadas publicadas) e Carga do dia (só editores: lê a pasta, calcula e publica).
- Cadastros: perfis de buffer nativos da plataforma (padrão por unidade × ponto de desacoplamento, replicado na matriz unidade × ponto × planejador MRP, semeada em 10/12/2026 do parametros_de_grupo.xlsx e das combinações do cadastro), grupos de planejamento (planejadores MRP + usuários) e parâmetros por item (DLT, lotes, janela do ADU, DAF e faixas). Perfil efetivo: item › matriz › padrão da unidade (`src/engine/master.ts`). O parametros_de_grupo.xlsx não é mais lido na carga. A coluna de planejador MRP do cadastro do SAP é reconhecida pelo nome (`planejadorCol`).
- Banco: `cfg/perfis`, `cfg/matriz`, `cfg/grupos` (só editores), `itens/{material}` (colaboradores), `runs/{dia}` + `runs/{dia}/chunks/{n}` (só editores gravam) e `dec/{dia}/items/{material}` (colaboradores gravam). O banco guarda só ids de quem decidiu; os nomes vêm do perfil.
- `npm run build:web` gera `dist/ddmrp-app.html`. `npx tsx scripts/make-sample.ts <pasta>` gera uma pasta do dia fictícia para testar.

## Uso
```
npm install
npm test
npx tsx scripts/parity.ts "C:\caminho\para\09.12.2026 - DDPMP"
```
Os arquivos de dados da empresa não entram no repositório.

## Variabilidade com pouco histórico (Eduardo, 02/01/2027)
- Amostra = dia com consumo nos 90 dias corridos. Com menos de 30% de amostras (menos de 27 dias), o CV sai de uma só série: o consumo diário dos 90 dias mais a demanda diária do horizonte da ADU (carteira e estrutura, sem atraso), em dias corridos, sem os dias bloqueados do calendário. Sem demanda no horizonte, vale só o consumo; sem consumo nos 90 dias, vale só a carteira.
- O percentual é campo do perfil (`amostras`), por unidade × desacoplamento × planejador, junto das faixas e dos fatores de lead time e de variabilidade. Bases gravadas antes do consumo diário não têm a contagem e seguem só com o consumo.

## Calibração dos parâmetros (Eduardo, 31/12/2026)
- Necessidade do item: menor vermelho ÷ amarelo que atende de 50 a 99% do consumo direto do estoque, repetindo o consumo diário (consumo.xlsx, até 180 dias corridos). Sem consumo diário guardado, ou com janela menor que dois lead times, é estimada por média e desvio. Menos de 5 dias com consumo = sem histórico.
- Proposta por unidade × ponto × planejador: faixas e fatores de menor estoque médio (vermelho + verde/2) que protegem a parcela-meta dos itens (padrão 80% do consumo em 80% dos itens, decisão do Eduardo de 01/01/2027; os dois percentuais são digitados na tela para simular e salvos em cfg/calib), dentro dos intervalos de Orlicky, 3ª ed. (2011), fig. 24-12 e 24-13. Menos de 10 itens com histórico: usa os itens da unidade × ponto, depois do ponto.
- A proposta sempre tem curto, médio e longo com itens (Eduardo, 01/01/2027), com ao menos 5% dos itens em cada faixa quando os DLTs permitem. Exige três DLTs diferentes e o maior ao menos o dobro do menor; com DLTs iguais ou próximos, a faixa vazia é permitida, sem pular do curto para o longo.
- Transição (Eduardo, 01/01/2027): no momento zero o estoque e as NIPs não mudam, só as camadas. A tela mostra o disparo da primeira rodada com os parâmetros atuais e com a proposta e, onde o topo do amarelo desce, em quantos dias corridos o fluxo encosta nele: (fluxo líquido − topo do amarelo) ÷ consumo médio real de 90 dias, ou ADU da carteira quando não há consumo.
- A cada carga ou recálculo o processo guarda a verificação (planejadores inadequados e itens que mudaram de classe). Nada muda no cadastro sem confirmação.
