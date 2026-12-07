# KamuflaTV Smart EPG

Este diretório recebe snapshots próprios do EPG, publicados automaticamente pelo workflow `.github/workflows/smart-epg.yml`.

## Arquivos gerados

- `epg-stremio.json`: programação indexada por ID de canal, consumida pelo KamuflaTV.
- `biblioteca_canais.json`: biblioteca gerada a partir dos IDs e nomes atuais dos canais Xtream, sem reaproveitar identificadores de catálogos antigos.
- `status.json`: horário da geração, cobertura e saúde do snapshot, incluindo a janela de programação.

## Janela de programação e atualização

O Smart EPG mantém **4 dias de programação: ontem, hoje, amanhã e depois de amanhã**, considerando o fuso `America/Sao_Paulo`. São mantidos apenas programas que cruzam essa janela; horários inválidos ou fora dela são excluídos, sem inventar programas.

O GitHub Actions sincroniza automaticamente **todos os dias às 05:00 (horário de Brasília)**, equivalente a `08:00 UTC`. Também permite execução manual em **Actions → KamuflaTV Smart EPG → Run workflow**.

O script valida a estrutura, a cobertura mínima de programas reais e a idade dos dados antes de substituir qualquer arquivo. Títulos como “No Data” e “Programação contínua” são descartados e não contam como cobertura. Se a origem falhar ou vier incompleta, o snapshot anterior permanece intacto.

## Fontes

O agregador upstream combina a programação Xtream do provedor com fontes XMLTV complementares, fontes públicas e guias regionais/oficiais configurados nele. O player também mantém suas fontes XMLTV complementares como fallback.

A Pesquisa Google não é usada como fonte de horários: a API Custom Search JSON está fechada para novos clientes e snippets de busca não constituem uma grade de programação confiável. O sistema prioriza dados XMLTV estruturados e fontes verificáveis.
