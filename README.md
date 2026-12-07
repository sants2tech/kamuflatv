# KamuflaTV Smart TV

Aplicação web estática da KamuflaTV, preparada para navegador de computador, celular e Smart TV.

## Publicação

O projeto utiliza o arquivo `index.html` como ponto de entrada. Para publicar pelo GitHub Pages:

1. Abra **Settings → Pages** no repositório.
2. Em **Build and deployment**, selecione **Deploy from a branch**.
3. Escolha a branch `main` e a pasta `/ (root)`.
4. Salve e aguarde a publicação.

## Estrutura

- `index.html`: aplicação, estilos, navegação, player, catálogo e guia de programação.
- `README.md`: instruções deste projeto.

Não é necessário instalar Node.js, executar build ou manter servidor próprio para servir os arquivos estáticos.

## Integrações externas

A aplicação consulta os serviços de conteúdo configurados no próprio HTML. A disponibilidade de canais, filmes, séries, metadados e programação depende do provedor, das credenciais, de CORS e da disponibilidade dos serviços. O GitHub Pages hospeda apenas a interface; não fornece nem garante os fluxos de mídia.

## Guia de programação (EPG)

O KamuflaTV consulta a programação diretamente na própria lista Xtream configurada, por canal, usando a ação `get_short_epg` da API do provedor. O guia, a grade temporal e as informações do player utilizam essa mesma origem.

O repositório não mantém banco EPG próprio, snapshots JSON, biblioteca paralela de IDs, feeds XMLTV complementares nem rotina automática para sincronizar EPG. A quantidade de programas e o período disponível dependem do que o provedor/lista disponibiliza para cada canal. Se um canal não tiver programação na lista, o KamuflaTV exibirá que não há dados, sem inventar horários ou títulos.

## Atualizações

Edite o `index.html` e publique as alterações na branch `main`. Recomenda-se testar a aplicação em navegador desktop e no dispositivo de destino após cada atualização.
