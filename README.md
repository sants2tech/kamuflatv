# KamuflaTV Smart TV

Aplicação web estática da KamuflaTV, preparada para navegador de computador, celular e Smart TV.

## Publicação

O projeto utiliza o arquivo `index.html` como ponto de entrada. Para publicar pelo GitHub Pages:

1. Abra **Settings → Pages** no repositório.
2. Em **Build and deployment**, selecione **Deploy from a branch**.
3. Escolha a branch `main` e a pasta `/ (root)`.
4. Salve e aguarde a publicação.

## Estrutura

- `index.html`: aplicação, estilos, navegação, player, catálogo e integração do guia de programação.
- `README.md`: instruções deste projeto.

Não é necessário instalar Node.js, executar build ou manter servidor próprio para servir os arquivos estáticos.

## Integrações externas

A aplicação consulta os serviços de conteúdo e o XMLTV configurados no próprio HTML. A disponibilidade de canais, filmes, séries, metadados e programação depende desses serviços externos, de suas credenciais, CORS e disponibilidade. O GitHub Pages hospeda apenas a interface; não fornece nem garante os fluxos de mídia.

## Atualizações

Edite o `index.html` e publique as alterações na branch `main`. Recomenda-se testar a aplicação em navegador desktop e no dispositivo de destino após cada atualização.

## KamuflaTV Smart EPG

O guia de programação combina o snapshot EPG próprio publicado em `/epg/` com o agregador [epg-xtream-personalizado](https://github.com/sants2tech/epg-xtream-personalizado) e fontes XMLTV complementares. O player tenta primeiro os arquivos locais do GitHub Pages e usa o agregador remoto como fallback automático.

O workflow **KamuflaTV Smart EPG** sincroniza e valida os arquivos diariamente às **05:00 (horário de Brasília / 08:00 UTC)**, mantendo uma janela de programação de **3 dias: hoje, amanhã e depois de amanhã**. Também permite execução manual em **Actions → KamuflaTV Smart EPG → Run workflow**. A validação verifica estrutura JSON, quantidade de canais, programas válidos, janela de datas e idade dos dados; em caso de falha, o snapshot anterior não é sobrescrito.

Arquivos publicados:
- `epg/epg-stremio.json`: programação por ID de canal;
- `epg/biblioteca_canais.json`: identidade, aliases e mapeamento regional;
- `epg/status.json`: horário e métricas da última sincronização.

A Pesquisa Google não é usada para inventar ou inferir horários. A API Custom Search JSON está fechada para novos clientes e resultados de pesquisa não são uma grade estruturada. O sistema prioriza XMLTV, dados do provedor e fontes regionais/oficiais configuradas no agregador.

## Identidade de canais e EPG

O arquivo `channel-registry.js` é a biblioteca de identidade usada pelo guia. Ela indexa o ID do catálogo, o nome canônico e os aliases publicados em `biblioteca_canais.json`. A resolução é conservadora: IDs têm prioridade; depois entram aliases exatos e equivalências regionais. Não existe mais um fuzzy global que possa associar uma afiliada de Minas à grade de São Paulo ou Brasília.

O gerador do repositório [epg-xtream-personalizado](https://github.com/sants2tech/epg-xtream-personalizado) publica, para cada canal, `epg_id`, `epg_source_ids`, `epg_source_names`, `epg_match_methods` e `coverage_source`. `coverage_source` distingue uma associação encontrada em fonte XMLTV de uma grade válida reaproveitada da execução anterior.
