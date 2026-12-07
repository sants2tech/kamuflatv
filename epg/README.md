# KamuflaTV Smart EPG

Este diretório recebe snapshots próprios do EPG, publicados automaticamente pelo workflow `.github/workflows/smart-epg.yml`.

## Arquivos gerados

- `epg-stremio.json`: programação indexada por ID de canal, consumida pelo KamuflaTV.
- `biblioteca_canais.json`: identidade, aliases e correspondências regionais.
- `status.json`: horário da geração, cobertura e saúde do snapshot.

## Atualização

O GitHub Actions sincroniza o agregador `sants2tech/epg-xtream-personalizado` duas vezes ao dia (09:00 e 21:00 UTC) e também permite execução manual em **Actions → KamuflaTV Smart EPG → Run workflow**.

O script valida a estrutura, a cobertura mínima, a quantidade de programas e a idade dos dados antes de substituir qualquer arquivo. Se a origem falhar ou vier incompleta, o snapshot anterior permanece intacto.

## Fontes

O agregador upstream combina a programação Xtream do provedor com fontes XMLTV complementares, fontes públicas e guias regionais/oficiais configurados nele. O player também mantém suas fontes XMLTV complementares como fallback.

A Pesquisa Google não é usada como fonte de horários: a API Custom Search JSON está fechada para novos clientes e snippets de busca não constituem uma grade de programação confiável. O sistema prioriza dados XMLTV estruturados e fontes verificáveis.
