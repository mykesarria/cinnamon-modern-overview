# Bases nativas para o Modern Overview

Esta comparação orienta a evolução do projeto sem portar código de GNOME Shell/KWin para Cinnamon. O alvo continua sendo Cinnamon 6.6, com as APIs de `Meta`, `Clutter`, `St` e DND efetivamente disponíveis nessa sessão.

## Práticas aproveitadas e preservadas

| Área | Referência | Política neste projeto |
| --- | --- | --- |
| Workspaces | GNOME e KWin tratam a cena de janelas como efeito do compositor; KWin oferece `WindowHeap`, mas o próprio guia o marca como API privada/instável. | Usar clones, ajuste e animações nativos do Cinnamon; montar apenas páginas visíveis/participantes da transição, sem portar `WindowHeap`/QML. |
| Arrasto | O Overview do GNOME permite mover janelas entre áreas; Cinnamon Expo já fornece `DND.makeDraggable` e alvos de workspace. | Manter a posse do arrasto com DND nativo, não reconstruir/mover o clone segurado durante layout, cancelar temporizadores de borda ao terminar e validar transferência/cancelamento. |
| Grid de apps | GNOME/KRunner operam sobre catálogo de apps, sem reler toda a árvore `.desktop` para cada tecla. | Reutilizar `Cinnamon.AppSystem`/CMenu e seu catálogo invalidável; montar ícones apenas nas linhas do viewport e pequena margem. |
| Pesquisa | GNOME usa provedores assíncronos com busca inicial, refinamento, IDs e metadados; Cinnamon já possui provedor, cancelamento e subbusca; KRunner usa runners. | Manter provedores independentes em termos de ciclo de vida, cancelar trabalho obsoleto, construir só linhas exibidas e conservar foco de edição. Não substituir a API nativa do Cinnamon por uma API do GNOME. |
| Arquivos | GNOME LocalSearch e KDE Baloo consultam índice criado fora do shell, evitando enumerar a Home a cada tecla. | Um indexador instalado pode ser provedor opcional no futuro, com verificação de cobertura. O fallback nativo deve continuar funcional sem daemon extra e com tempo/objetos temporários limitados. |

Fontes: [GNOME SearchProvider2](https://developer.gnome.org/documentation/tutorials/search-provider.html), [GNOME LocalSearch](https://gnome.pages.gitlab.gnome.org/localsearch/endpoint.html), [KRunner](https://develop.kde.org/docs/plasma/krunner/), [Baloo](https://docs.kde.org/trunk_kf6/en/plasma-desktop/kcontrol/baloo/baloo.pdf), [efeitos KWin](https://develop.kde.org/docs/plasma/kwineffect/), além do código Cinnamon instalado em `/usr/share/cinnamon/js/ui/search.js`, `/usr/share/cinnamon/js/ui/dnd.js` e `/usr/share/cinnamon/js/ui/overview.js`.

## Patch de trabalho atual

O arquivo `src/searchResults.ts` deixa de criar um `Gio.File` filho e ler `time::modified` para cada arquivo cujo nome não corresponde à consulta. Continua criando o filho para resultados e diretórios que serão percorridos. Isso mantém escopo, ordenação dos candidatos, busca recursiva, limites de tempo e DND inalterados, mas diminui alocações no ramo associado à retenção nativa observada. `tests/fluidity-regressions.js` verifica explicitamente esse limite de trabalho.

O mesmo ramo agora reaproveita o `Gio.File` já criado para cada subdiretório enfileirado, em vez de recriá-lo a partir do caminho, e reutiliza o nome normalizado ao calcular a pontuação. Testes cobrem a contagem de objetos de raiz e a correspondência de nomes com acentos/separadores. Isso reduz trabalho temporário, mas não demonstra, sozinho, redução da memória privada do Cinnamon.

Workspaces, arrasto e grid não receberam reescrita: mantêm as propriedades de base acima. Houve duas mudanças pontuais e cobertas por regressão: o arrasto deixa de acionar troca de workspace quando o ponteiro já saiu da geometria do monitor, e a lista curta de busca de apps conserva apenas os melhores candidatos durante a ordenação, sem alterar a busca completa do grid nem sua classificação. As constantes de movimento e a propriedade do DND nativo permanecem intactas.

Uma rodada posterior de cálculos manteve essa arquitetura: cada layout lê uma vez a geometria de cada janela para encaixe e alinhamento; a rolagem do grid visita as linhas montadas e visíveis em vez de percorrer todos os placeholders; e a pontuação de arquivos descarta nomes não correspondentes antes de normalizar o stem sem extensão. Testes simulados de layout, viewport e busca passaram. Essas mudanças reduzem leituras/trabalho no caminho quente, mas ainda não demonstram ganho de FPS, CPU ou memória no Cinnamon real.

Também foi corrigida a navegação espacial por teclado entre janelas de monitores diferentes: as setas continuam priorizando uma janela local na direção escolhida e, na borda, passam à melhor candidata visível em outro monitor. Tab mantém a troca explícita de monitor. Há testes para monitores lado a lado, empilhados e para a rota de teclas do próprio Overview; a confirmação na sessão Cinnamon real ainda é necessária.

## Próximas decisões, separadas deste patch

Os itens abaixo **não são correções concluídas**. São medições ou possíveis evoluções que dependem de resultado nativo e de decisão de produto; não se deve descrevê-los como implementados.

1. Medir o fallback de arquivos compilado no Cinnamon real, comparando CPU/PSS/resultado com a versão instalada. O teste simulado não comprova redução de RSS nem resolve a retenção observada.
2. Prototipar LocalSearch como provedor opcional por D-Bus, sem chamar uma CLI a cada tecla; comparar a cobertura do índice com a busca atual antes de decidir a política de fallback. Não assumir que GNOME SearchProvider2 é uma API do Cinnamon.
3. Refinar candidatos anteriores apenas quando o conjunto anterior é completo. Isso é seguro para um catálogo de apps estável, mas pode esconder arquivos se a busca anterior parou por tempo/diretórios.
4. Preservar o orçamento de frame, lifecycle e DND já cobertos; medir apresentação real/FPS antes de alterar constantes de movimento.

## Comparação com o Overview do Cinnamon, 2026-12-23

`overview.js`, `workspace.js` e `workspacesView.js` foram comparados com as versões 5.0, 5.4, 6.0, 6.4, 6.6.0, 6.6.9, 6.8.0, 6.8.7 e com o `master` do dia. Nossa base é a da série 6.0 a 6.4. Da 6.4 para a 6.6.9 só o Tweener deu lugar ao `ease()`, que já usamos. Os três arquivos da 6.8.7 são iguais aos do `master`. Mudanças do Cinnamon depois da 6.6:

| Commit | O que muda | Aqui |
| --- | --- | --- |
| `bfc454e7` | Classes GObject, sinais com `connectObject` | Só estilo; temos classes e limpeza próprias |
| `c8e02880` | Fundo por monitor | Já usado |
| `3eca4387`, `ed81d01b` | Bloqueio de tela interno, `onDismiss` em `pushModal` | Já usado |
| `1d86f33f`, `7334d060` | `Main.switcherGroup`, `window_group` escondido | Já usado |
| `101f790f`, `acc91032` | Escurecimento por efeito | Temos o nosso |
| `21280f90`, `2f857859`, `71b4cb38`, `a2c35553` | Gestos que seguem os dedos e correções | Já coberto por `overviewBridge` e `workspaceSwipe` |
| `ccfea90e` | Soltar o Super do atalho não fecha | Não acontecia aqui (testado) |
| `750142c4` | Fechar durante um arrasto | Já coberto |
| `b86a62df` | Arremesso com o dedo medido pela velocidade | Já usamos distância e velocidade |
| `f993c506` | Sem arredondar posições | Já é assim nas prévias |
| `beee1361` | Aviso de espaço vazio some durante o arrasto | **Faltava**, corrigido (só com mais de um monitor) |
| `2689309d` | Ícone genérico que só os temas do Mint tinham | **Faltava**, corrigido |

Os demais arquivos do projeto não derivam do Cinnamon: comparados com todo o `js/` e todos os applets da 6.6.9, só `overview`, `workspace`, `workspacesView`, `windowClone`, `windowOverlay`, `windowContextMenu` e `workspaceSwipe` têm linhas em comum com ele, todas daqueles três arquivos.

Também foram lidas as diferenças entre a 6.6.9 e a 6.8.7 nas partes que usamos sem copiar: `dnd`, `popupMenu`, `cinnamonEntry`, `panel`, `layout`, `applet`, `settings` e as funções de `main`, `util` e `windowUtils`. Nada que chamamos saiu ou mudou de comportamento. A novidade `chromeRaise` (painel sobre uma janela em tela cheia) foi testada ao vivo: abrir e fechar a visão nesse estado dá o mesmo resultado que no Overview original.

Em Wayland, na 6.8.7, um toque em tela não chega às prévias nem no Overview original: lá só os gestos do touchpad e o mouse funcionam.
