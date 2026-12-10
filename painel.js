// MEDMAX — Painel institucional (Amigo + MedClinic) — v6.5.0
// Este arquivo é carregado pelo "carregador remoto" instalado no Tampermonkey.
// Para alterar o painel, edite este arquivo no GitHub: as TVs atualizam sozinhas em até ~2 min.
// NÃO coloque o token aqui — o repositório é público.

(function () {
    'use strict';

    // ============================================================
    // CONFIGURAÇÕES
    // ============================================================

    const CANAL_ID = 'UCvdwhh_fDyWccR42-rReZLw';

    // Fonte remota: o mesmo live.txt do repositório. A API é consultada primeiro (troca em até 90 s);
    // o raw só entra se a API bloquear, e tem cache de até 5 min.
    const FONTE_RAW_URL = 'https://raw.githubusercontent.com/gabrielnobre1908-source/medmax-tv/main/live.txt';
    const FONTE_API_URL = 'https://api.github.com/repos/gabrielnobre1908-source/medmax-tv/contents/live.txt';

    // Chamador do MedClinic que fica embutido (invisível) dentro do painel do Amigo.
    // Deixe '' para não embutir. Ctrl+Shift+K troca o link só neste computador.
    const CHAMADOR_MEDCLINIC_URL = 'https://appmedclinic.com.br/chamador/3749b8d7-e4fc-44c2-b7d8-77fb28f3368c';

    const ORIGEM_AMIGO = 'https://external.amigoapp.com.br';
    const ORIGEM_MEDCLINIC = 'https://appmedclinic.com.br';

    // Token do GitHub (opcional, só leitura). Sem token o GitHub permite 60 consultas/hora,
    // então o script consulta a cada 90 s. Com token o limite vai a 5.000/hora e a consulta
    // passa a ser a cada 10 s — a troca de vídeo pela IA aparece quase na hora.
    // O token fica só no carregador do Tampermonkey (nunca neste arquivo, que é público).
    const GITHUB_TOKEN = (typeof MEDMAX_CONFIG !== 'undefined' && MEDMAX_CONFIG && MEDMAX_CONFIG.token) || '';

    const CHECAR_FONTE_MS = GITHUB_TOKEN ? 10000 : 90000;
    const INTERVALO_MINIMO_CONSULTA_MS = GITHUB_TOKEN ? 8000 : 75000;
    const TIMEOUT_FONTE_MS = 8000;
    const MAX_ATRASO_SEG = 0;
    const CHECAR_ATRASO_MS = 10000;

    const DEPURAR = true;
    // Reserva quando a fonte falha: o canal da CNN Brasil (o antigo JU2xDvwQjDY dava erro 150).
    const VIDEO_RESERVA_ID = CANAL_ID;
    const ATUALIZAR_VIDEO_MIN = 180;
    const TEMPO_EXIBICAO_PAINEL = 8000;
    const TEMPO_EXIBICAO_CHAMADOR = 8000;  // mesmo tempo do Amigo

    const LOGO_CLINICA_LARGURA = '60%';
    const LOGO_ALTURA_MAXIMA = '14vh';

    const SOM_SEMPRE_LIGADO = true;
    const VOLUME_PADRAO = 30;
    const DETECTAR_POR_TEXTO = true;
    const ESPERA_PLAYER_MS = 30000;

    // ============================================================
    // CONTEXTO — onde o script está rodando
    // ============================================================

    const EH_TOPO = (function () {
        try { return window.top === window.self; } catch (e) { return false; }
    })();
    const EH_AMIGO = location.origin === ORIGEM_AMIGO;
    const EH_CHAMADOR = location.origin === ORIGEM_MEDCLINIC && /^\/chamador\//.test(location.pathname);
    const EH_TOTEM = location.origin === ORIGEM_MEDCLINIC && /^\/totem\//.test(location.pathname);

    const MODO = EH_TOTEM ? 'totem'
        : (!EH_TOPO && EH_CHAMADOR) ? 'detector'
        : EH_TOPO ? 'painel'
        : 'ignorar';

    function logDiag(etapa, dados) {
        const horario = new Date().toLocaleTimeString('pt-BR', {
            hour12: false,
            fractionalSecondDigits: 3
        });
        console.log(
            '%c[MEDMAX v6.5.0 ' + MODO + ' ' + horario + '] ' + etapa,
            'color:#16a34a;font-weight:bold',
            dados || ''
        );
    }

    // ============================================================
    // DETECÇÃO COMPARTILHADA (áudio + texto)
    // ============================================================

    // Texto que não conta como chamada (aviso de som, relógio etc.).
    const TEXTO_IGNORADO = [
        /Toque para ativar o som/gi,
        /Clique em qualquer lugar para habilitar o alerta sonoro/gi,
        /Pressione OK no controle para ativar o som\.?/gi,
        /Aumente o volume da TV e verifique se ela não está no mudo\.?/gi
    ];

    function instalarDetectorAudio(aoDetectar, deveIgnorar) {
        const playOriginal = HTMLMediaElement.prototype.play;

        HTMLMediaElement.prototype.play = function () {
            try {
                if (this.tagName === 'AUDIO' || this instanceof HTMLAudioElement) {
                    const silencioso = this.muted || this.volume === 0;

                    if (DEPURAR) {
                        console.log(
                            '[Painel] áudio play | src=' +
                            String(this.currentSrc || this.src || '(vazio)').slice(0, 60) +
                            ' | muted=' + this.muted + ' | volume=' + this.volume
                        );
                    }

                    if (!silencioso && !(deveIgnorar && deveIgnorar())) {
                        aoDetectar('áudio');
                    }
                }
            } catch (e) {}

            return playOriginal.apply(this, arguments);
        };
    }

    function instalarDetectorTexto(aoDetectar, elementosExcluidos) {
        const textoPagina = function () {
            let t = '';
            const excluidos = elementosExcluidos();

            for (const el of document.body.children) {
                if (excluidos.indexOf(el) !== -1) continue;
                if (el.tagName === 'SCRIPT' || el.tagName === 'IFRAME') continue;
                t += ' ' + (el.innerText || '');
            }

            TEXTO_IGNORADO.forEach(function (re) { t = t.replace(re, ''); });

            return t.replace(/[0-9:.\/\s]+/g, '').trim();
        };

        const inicio = Date.now();
        let ultimo = textoPagina();
        let deb;
        let ignorarTextoAte = 0;
        let tRebase;

        const rebase = function (ms) {
            ignorarTextoAte = Date.now() + ms;
            clearTimeout(tRebase);
            tRebase = setTimeout(function () { ultimo = textoPagina(); }, ms + 100);
        };

        window.addEventListener('resize', function () { rebase(2500); });
        document.addEventListener('fullscreenchange', function () { rebase(2500); });

        new MutationObserver(function () {
            clearTimeout(deb);
            deb = setTimeout(function () {
                const atual = textoPagina();
                if (atual === ultimo) return;
                ultimo = atual;
                if (Date.now() < ignorarTextoAte) return;
                if (Date.now() - inicio > 5000) aoDetectar('texto');
            }, 400);
        }).observe(document.body, { childList: true, subtree: true, characterData: true });

        return { rebase: rebase };
    }

    // O chamador do MedClinic só toca som depois de um toque na tela.
    // Na TV ninguém toca, então o script "clica" no aviso sozinho.
    function destravarSomChamador(aoDestravar) {
        const acharAviso = function () {
            const direto = document.querySelector('.audio-unlock-overlay');
            if (direto) return direto;

            // Reserva: o menor div/botão que contém o texto do aviso.
            const candidatos = Array.prototype.filter.call(
                document.querySelectorAll('div, button'),
                function (el) { return /Toque para ativar o som/i.test(el.textContent || ''); }
            );
            if (!candidatos.length) return null;
            candidatos.sort(function (a, b) {
                return a.getElementsByTagName('*').length - b.getElementsByTagName('*').length;
            });
            return candidatos[0];
        };

        const tentar = function () {
            const alvo = acharAviso();
            if (!alvo) return false;

            try { alvo.click(); } catch (e) {}

            setTimeout(function () {
                if (!acharAviso()) {
                    logDiag('SOM DO CHAMADOR ATIVADO AUTOMATICAMENTE');
                    if (aoDestravar) aoDestravar();
                } else {
                    logDiag('AVISO DE SOM NÃO SAIU COM O CLIQUE AUTOMÁTICO');
                }
            }, 300);
            return true;
        };

        let tentativas = 0;
        const rapido = setInterval(function () {
            tentativas++;
            tentar();
            if (tentativas >= 30) clearInterval(rapido);
        }, 2000);

        // O aviso pode voltar depois de uma reconexão.
        setInterval(tentar, 30000);
        document.addEventListener('pointerdown', function () { setTimeout(tentar, 200); }, true);
    }

    // ============================================================
    // MODO DETECTOR — chamador MedClinic dentro do iframe do Amigo
    // Não cria vídeo; só avisa o painel do Amigo que houve chamada.
    // ============================================================

    function iniciarDetector() {
        let ultimoAviso = 0;

        const avisarPainel = function (origem) {
            const agora = Date.now();
            if (agora - ultimoAviso < 800) return;
            ultimoAviso = agora;

            logDiag('CHAMADA DETECTADA NO MEDCLINIC → avisando o painel', origem);

            try {
                window.parent.postMessage({ tipo: 'medmax-chamada', origem: origem }, ORIGEM_AMIGO);
            } catch (e) {
                logDiag('ERRO AO AVISAR O PAINEL', e.message);
            }
        };

        instalarDetectorAudio(avisarPainel);

        let texto = null;
        if (DETECTAR_POR_TEXTO) {
            texto = instalarDetectorTexto(avisarPainel, function () { return []; });
        }

        destravarSomChamador(function () {
            if (texto) texto.rebase(1500);
        });

        // Teste: o painel pode pedir um "ping" para conferir que o detector está vivo.
        window.addEventListener('message', function (e) {
            if (e.origin !== ORIGEM_AMIGO || e.source !== window.parent) return;
            if (e.data && e.data.tipo === 'medmax-ping') {
                window.parent.postMessage({ tipo: 'medmax-pong' }, ORIGEM_AMIGO);
            }
        });

        logDiag('DETECTOR DO CHAMADOR MEDCLINIC INICIADO (sem vídeo)');
    }

    // ============================================================
    // MODO PAINEL — Amigo (com chamador embutido) ou chamador avulso
    // ============================================================

    function iniciarPainel() {

        let consultaEmAndamento = false;
        let ultimaConsultaInicio = 0;
        let bloquearApiAte = 0;
        let ultimaRecarga = 0;

        let playerLoadId = 0;
        let playerWatchdog = null;
        let playerLoadInicio = 0;

        let overlay = null;
        let iframeYT = null;
        let timeoutRetorno = null;

        let chamadorBox = null;
        let chamadorFrame = null;
        let detectorVivo = false;

        let mutado = true;
        let painelVisivel = false;
        let aguardandoPrompt = false;
        let playerOk = false;
        let emFalha = false;
        let usandoReserva = false;

        let ignorarInfoAte = 0;
        let mudoReal = true;
        let volumeReal = -1;
        let somBloqueado = false;

        let ultimoUnmute = 0;
        let volumeAlvo = VOLUME_PADRAO;
        let volumeAplicado = false;
        let ultimoSetVolume = 0;

        let tempoAtual = 0;
        let duracaoAtual = 0;
        let estadoPlayer = -1;

        let ehLive = false;
        let duracaoAnterior = 0;
        let duracaoAnteriorTs = 0;
        let ultimoSalto = 0;

        let ignorarAteRedim = 0;

        // --------------------------------------------------------
        // Player
        // --------------------------------------------------------

        function yt(func, args) {
            try {
                if (iframeYT && iframeYT.contentWindow) {
                    iframeYT.contentWindow.postMessage(
                        JSON.stringify({ event: 'command', func: func, args: args === undefined ? '' : args }),
                        '*'
                    );
                }
            } catch (e) {}
        }

        function garantirSom(tentativa, preservarVolume) {
            if (!SOM_SEMPRE_LIGADO || painelVisivel || emFalha || somBloqueado) return;

            tentativa = tentativa || 0;
            preservarVolume = preservarVolume === true;
            ultimoUnmute = Date.now();

            yt('unMute');

            if (!preservarVolume && volumeAlvo !== null) {
                ultimoSetVolume = Date.now();
                yt('setVolume', [volumeAlvo]);
            }

            if (tentativa < 5) {
                setTimeout(function () {
                    const somErrado = mudoReal !== false;
                    const volumeErrado = !preservarVolume && volumeAlvo !== null && volumeReal !== volumeAlvo;
                    if (!painelVisivel && (somErrado || volumeErrado)) {
                        garantirSom(tentativa + 1, preservarVolume);
                    }
                }, 1500);
            }
        }

        // Caixa "Informe o código da clínica" do Amigo: o vídeo não pode cobri-la.
        function promptAmigoAberto() {
            return EH_AMIGO && !!document.querySelector('.sweet-alert.visible, .sweet-alert.showSweetAlert');
        }

        // O vídeo nunca sai da tela de verdade (display:none faz o YouTube pausar e
        // voltar com atraso). Ele só fica transparente e sem receber cliques.
        function exibirOverlay(sim) {
            if (!overlay) return;
            overlay.style.setProperty('display', 'block', 'important');
            overlay.style.setProperty('opacity', sim ? '1' : '0', 'important');
            overlay.style.setProperty('pointer-events', sim ? 'auto' : 'none', 'important');
        }

        function overlayVisivel() {
            return !!overlay && overlay.style.opacity !== '0' && overlay.style.display !== 'none';
        }

        let avisoSom = null;
        function mostrarAvisoSom(sim) {
            if (!overlay) return;
            if (!avisoSom) {
                avisoSom = document.createElement('div');
                avisoSom.textContent = '🔇 Clique na tela ou aperte OK no controle para ativar o som';
                avisoSom.style.cssText =
                    'position:absolute!important;left:50%!important;bottom:4vh!important;' +
                    'transform:translateX(-50%)!important;z-index:5!important;' +
                    'background:rgba(0,0,0,.75)!important;color:#fff!important;' +
                    'font:600 2.2vh sans-serif!important;padding:1vh 2vh!important;' +
                    'border-radius:1vh!important;pointer-events:none!important;';
                overlay.appendChild(avisoSom);
            }
            avisoSom.style.setProperty('display', sim ? 'block' : 'none', 'important');
        }

        function mostrarVideo() {
            if (!overlay || emFalha) return;

            esconderChamador();

            if (promptAmigoAberto()) {
                aguardandoPrompt = true;
                painelVisivel = true;
                exibirOverlay(false);
                return;
            }

            painelVisivel = false;
            exibirOverlay(true);

            yt('playVideo');

            if (SOM_SEMPRE_LIGADO) garantirSom();
            else if (!mutado) yt('unMute');

            setTimeout(verificarAtraso, 3000);
        }

        function mostrarPainel() {
            if (!overlay) return;
            painelVisivel = true;
            exibirOverlay(false);
            yt('mute');
        }

        function mostrarChamador() {
            if (!chamadorBox) return;
            chamadorBox.style.setProperty('opacity', '1', 'important');
        }

        function esconderChamador() {
            if (!chamadorBox) return;
            chamadorBox.style.setProperty('opacity', '0', 'important');
        }

        // fonte: 'local' (chamada na própria página) ou 'medclinic' (veio do iframe)
        function aoTocaPainel(origem, fonte) {
            if (DEPURAR) console.log('[Painel] chamada detectada por: ' + (origem || 'desconhecido'));

            if (timeoutRetorno) clearTimeout(timeoutRetorno);

            if (fonte === 'medclinic') mostrarChamador();
            else esconderChamador();

            mostrarPainel();

            timeoutRetorno = setTimeout(
                mostrarVideo,
                fonte === 'medclinic' ? TEMPO_EXIBICAO_CHAMADOR : TEMPO_EXIBICAO_PAINEL
            );
        }

        // --------------------------------------------------------
        // Fontes de vídeo
        // --------------------------------------------------------

        function montarUrl(fonte) {
            const base = 'autoplay=1&mute=1&controls=1&rel=0&showinfo=0&enablejsapi=1&loop=1';

            if (/^UC[\w-]{22}$/.test(fonte)) {
                return 'https://www.youtube.com/embed?listType=playlist&list=UULV' + fonte.slice(2) + '&' + base;
            }
            return 'https://www.youtube.com/embed/' + fonte + '?' + base + '&playlist=' + fonte;
        }

        function extrairFonte(texto) {
            texto = (texto || '').trim();
            let m;
            if ((m = texto.match(/UC[\w-]{22}/))) return m[0];
            if ((m = texto.match(/[?&]v=([\w-]{11})/))) return m[1];
            if ((m = texto.match(/(?:youtu\.be\/|\/live\/|\/embed\/)([\w-]{11})/))) return m[1];
            if (/^[\w-]{11}$/.test(texto)) return texto;
            return null;
        }

        function fonteAtual() {
            try { return localStorage.getItem('fonte-video') || CANAL_ID; } catch (e) { return CANAL_ID; }
        }

        function fonteEmUso() {
            return usandoReserva ? reservaPara(fonteAtual()) : fonteAtual();
        }

        function reservaPara(fonte) {
            return VIDEO_RESERVA_ID || null;
        }

        function salvarFonte(f) {
            try {
                if (!f || f === CANAL_ID) localStorage.removeItem('fonte-video');
                else localStorage.setItem('fonte-video', f);
            } catch (e) {}
        }

        function trocarFonte() {
            const entrada = window.prompt(
                'Cole o link de uma live (ou o ID de outro canal, que começa com UC).\n' +
                'Deixe em branco para voltar ao padrão (CNN Brasil).\n' +
                'Vale só neste computador, até você mudar a fonte remota.',
                ''
            );
            if (entrada === null) return;

            if (entrada.trim() === '') {
                salvarFonte(null);
            } else {
                const f = extrairFonte(entrada);
                if (!f) { window.alert('Não consegui reconhecer esse link/ID.'); return; }
                salvarFonte(f);
            }

            usandoReserva = false;
            recarregarPlayer('troca manual');
        }

        // --------------------------------------------------------
        // Chamador MedClinic embutido (só no Amigo)
        // --------------------------------------------------------

        function urlChamador() {
            try {
                const local = localStorage.getItem('chamador-medclinic-url');
                if (local !== null) return local;
            } catch (e) {}
            return CHAMADOR_MEDCLINIC_URL;
        }

        function criarChamadorEmbutido() {
            const url = urlChamador();
            if (!EH_AMIGO || !url) return;

            chamadorBox = document.createElement('div');
            chamadorBox.id = 'medmax-chamador-medclinic';
            // Fica sempre carregado e ativo, mas transparente e sem receber cliques.
            chamadorBox.style.cssText =
                'position:fixed!important;inset:0!important;z-index:2147482900!important;' +
                'opacity:0!important;pointer-events:none!important;background:#fff!important;' +
                'transition:opacity .25s!important;';

            chamadorFrame = document.createElement('iframe');
            chamadorFrame.id = 'medmax-chamador-frame';
            chamadorFrame.src = url;
            chamadorFrame.allow = 'autoplay';
            chamadorFrame.style.cssText =
                'width:100%!important;height:100%!important;border:0!important;display:block!important;';

            chamadorBox.appendChild(chamadorFrame);
            document.body.appendChild(chamadorBox);

            chamadorFrame.addEventListener('load', function () {
                logDiag('CHAMADOR MEDCLINIC CARREGOU NO IFRAME');
                // Confere se o script está rodando dentro do iframe.
                setTimeout(function () {
                    try { chamadorFrame.contentWindow.postMessage({ tipo: 'medmax-ping' }, ORIGEM_MEDCLINIC); } catch (e) {}
                }, 3000);
                setTimeout(function () {
                    if (!detectorVivo) {
                        logDiag('ATENÇÃO: o detector não respondeu dentro do iframe do MedClinic. ' +
                            'Confira no Tampermonkey se o script está ativo e se "Executar em frames" está permitido.');
                    }
                }, 8000);
            });

            window.addEventListener('message', function (e) {
                if (e.origin !== ORIGEM_MEDCLINIC) return;
                if (!chamadorFrame || e.source !== chamadorFrame.contentWindow) return;
                const d = e.data;
                if (!d || typeof d !== 'object') return;

                if (d.tipo === 'medmax-pong') {
                    detectorVivo = true;
                    logDiag('DETECTOR DO MEDCLINIC RESPONDEU — OK');
                } else if (d.tipo === 'medmax-chamada') {
                    detectorVivo = true;
                    aoTocaPainel('MedClinic (' + (d.origem || '?') + ')', 'medclinic');
                }
            });

            // Recarrega o chamador de tempos em tempos (sessão/socket longos costumam cair).
            setInterval(function () {
                if (painelVisivel) return;
                chamadorFrame.src = urlChamador();
            }, 6 * 60 * 60 * 1000);

            logDiag('CHAMADOR MEDCLINIC EMBUTIDO', { url: url });
        }

        function trocarChamador() {
            const atual = urlChamador();
            const entrada = window.prompt(
                'Link do chamador do MedClinic para embutir neste painel.\n' +
                'Deixe em branco para desativar. Vale só neste computador.',
                atual
            );
            if (entrada === null) return;
            try { localStorage.setItem('chamador-medclinic-url', entrada.trim()); } catch (e) {}
            location.reload();
        }

        // --------------------------------------------------------
        // Consulta remota
        // --------------------------------------------------------

        function requisicao(url, comoApi, cabecalhosExtras) {
            return new Promise(function (resolve, reject) {
                if (typeof GM_xmlhttpRequest !== 'function') {
                    reject(new Error('GM_xmlhttpRequest indisponível — confira @grant'));
                    return;
                }

                const headers = { 'Cache-Control': 'no-cache' };
                if (comoApi) headers.Accept = 'application/vnd.github+json';
                if (comoApi && GITHUB_TOKEN) headers.Authorization = 'Bearer ' + GITHUB_TOKEN;
                if (cabecalhosExtras) Object.keys(cabecalhosExtras).forEach(function (k) { headers[k] = cabecalhosExtras[k]; });

                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    timeout: TIMEOUT_FONTE_MS,
                    headers: headers,
                    onload: function (resposta) {
                        if (resposta.status === 304) {
                            resolve({ status: 304, naoMudou: true, texto: null });
                            return;
                        }
                        const etagResp = ((resposta.responseHeaders || '').match(/^etag:\s*(.*)$/im) || [])[1];
                        if (resposta.status >= 200 && resposta.status < 300) {
                            if (!comoApi) {
                                resolve({ status: resposta.status, texto: resposta.responseText || '' });
                                return;
                            }
                            try {
                                const arquivo = JSON.parse(resposta.responseText || '{}');
                                if (!arquivo.content) { reject(new Error('A API não retornou o conteúdo do live.txt')); return; }
                                const binario = atob(arquivo.content.replace(/\s/g, ''));
                                const bytes = Uint8Array.from(binario, function (c) { return c.charCodeAt(0); });
                                resolve({ status: resposta.status, etag: etagResp ? etagResp.trim() : null, texto: new TextDecoder('utf-8').decode(bytes) });
                            } catch (erro) {
                                reject(new Error('Não foi possível interpretar a resposta da API: ' + erro.message));
                            }
                            return;
                        }

                        const cab = resposta.responseHeaders || '';
                        const obter = function (nome) {
                            const l = cab.match(new RegExp('^' + nome + ':\\s*(.*)$', 'im'));
                            return l ? l[1].trim() : null;
                        };
                        const erro = new Error('HTTP ' + resposta.status);
                        erro.status = resposta.status;
                        erro.rateLimitRemaining = obter('X-RateLimit-Remaining');
                        erro.rateLimitReset = obter('X-RateLimit-Reset');
                        erro.retryAfter = obter('Retry-After');
                        reject(erro);
                    },
                    onerror: function () { reject(new Error('Falha de rede')); },
                    ontimeout: function () { reject(new Error('Tempo limite excedido (' + TIMEOUT_FONTE_MS + ' ms)')); }
                });
            });
        }

        // API primeiro: reflete a troca do live.txt na hora (o raw tem cache de até 5 min).
        // Usa ETag: quando nada mudou o GitHub responde 304, que não gasta o limite de 60/hora.
        let apiEtag = null;
        let apiUltimoTexto = null;

        async function lerFonteRemota() {
            const busca = 'nocache=' + Date.now() + '-' + Math.random().toString(36).slice(2);

            if (Date.now() >= bloquearApiAte) {
                try {
                    const extras = (apiEtag && apiUltimoTexto !== null) ? { 'If-None-Match': apiEtag } : null;
                    const r = await requisicao(FONTE_API_URL + '?ref=main', true, extras);

                    if (r.naoMudou) {
                        return { status: 304, texto: apiUltimoTexto, via: 'api (sem mudança)' };
                    }
                    if (r.etag) apiEtag = r.etag;
                    apiUltimoTexto = r.texto;
                    r.via = 'api';
                    return r;
                } catch (e) {
                    const reset = Number(e.rateLimitReset || 0);
                    const retry = Number(e.retryAfter || 0);
                    if ((e.status === 403 || e.status === 429)) {
                        bloquearApiAte = Math.max(
                            reset * 1000,
                            Date.now() + (retry ? retry * 1000 : 10 * 60 * 1000)
                        );
                    }
                    logDiag('API FALHOU — usando o raw (pode atrasar até 5 min)', {
                        mensagem: e.message,
                        apiLiberadaAs: bloquearApiAte > Date.now()
                            ? new Date(bloquearApiAte).toLocaleTimeString('pt-BR') : null
                    });
                }
            }

            const r = await requisicao(FONTE_RAW_URL + '?' + busca, false);
            r.via = 'raw';
            return r;
        }

        // Várias abas do painel abertas = várias consultas ao GitHub (era isso que estourava
        // o limite de 60/hora e dava 403). Agora as abas combinam entre si pelo armazenamento
        // do Tampermonkey: só uma consulta a cada 75 s, e o resultado vale para todas.
        const CHAVE_GLOBAL = 'medmax-consulta-fonte';

        function lerGlobal() {
            try { return GM_getValue(CHAVE_GLOBAL, null) || { ts: 0, fonte: null, apiBloqueadaAte: 0 }; }
            catch (e) { return { ts: 0, fonte: null, apiBloqueadaAte: 0 }; }
        }

        function gravarGlobal(dados) {
            try { GM_setValue(CHAVE_GLOBAL, Object.assign(lerGlobal(), dados)); } catch (e) {}
        }

        function aplicarFonte(nova, via) {
            if (!nova || nova === fonteAtual()) return;
            logDiag('MUDANÇA DE FONTE', { de: fonteAtual(), para: nova, via: via });
            salvarFonte(nova);
            usandoReserva = false;
            recarregarPlayer('alteração remota');
        }

        try {
            GM_addValueChangeListener(CHAVE_GLOBAL, function (nome, antigo, novo, remoto) {
                if (remoto && novo && novo.fonte) aplicarFonte(novo.fonte, 'outra aba');
            });
        } catch (e) {}

        async function checarFonteRemota(origem) {
            const agora = Date.now();

            if (consultaEmAndamento) return;

            const global = lerGlobal();
            if (global.apiBloqueadaAte > bloquearApiAte) bloquearApiAte = global.apiBloqueadaAte;

            if (agora - (global.ts || 0) < INTERVALO_MINIMO_CONSULTA_MS) {
                // Outra aba (ou esta) consultou há pouco: usa o resultado dela.
                if (global.fonte) aplicarFonte(global.fonte, 'consulta recente de outra aba');
                return;
            }

            consultaEmAndamento = true;
            ultimaConsultaInicio = agora;
            gravarGlobal({ ts: agora }); // reserva a vez antes de consultar

            try {
                const resposta = await lerFonteRemota();
                const txt = resposta.texto.trim();
                const nova = (txt === '' || /^padrao$/i.test(txt)) ? CANAL_ID : extrairFonte(txt);

                logDiag('FONTE REMOTA LIDA', {
                    origem: origem || 'timer',
                    via: resposta.via,
                    duracao: Date.now() - agora,
                    conteudo: txt,
                    fonteInterpretada: nova
                });

                if (!nova) return;
                gravarGlobal({ ts: Date.now(), fonte: nova, apiBloqueadaAte: bloquearApiAte });
                aplicarFonte(nova, resposta.via);

            } catch (e) {
                gravarGlobal({ apiBloqueadaAte: bloquearApiAte });
                logDiag('ERRO NA CONSULTA REMOTA', {
                    mensagem: e.message,
                    status: e.status || null,
                    apiBloqueadaAte: bloquearApiAte ? new Date(bloquearApiAte).toLocaleTimeString('pt-BR') : null
                });
            } finally {
                consultaEmAndamento = false;
            }
        }

        // --------------------------------------------------------
        // Recarga e falhas do player
        // --------------------------------------------------------

        function recarregarPlayer(motivo) {
            if (!iframeYT) return;

            playerLoadId++;
            const id = playerLoadId;

            if (playerWatchdog) { clearTimeout(playerWatchdog); playerWatchdog = null; }

            playerOk = false;
            mudoReal = true;
            tempoAtual = 0;
            duracaoAtual = 0;
            estadoPlayer = -1;
            volumeReal = -1;
            volumeAplicado = false;
            ehLive = false;
            duracaoAnterior = 0;
            duracaoAnteriorTs = 0;
            ignorarInfoAte = Date.now() + 8000;
            ultimaRecarga = Date.now();
            playerLoadInicio = ultimaRecarga;

            logDiag('RECARGA DO PLAYER', { id: id, motivo: motivo || 'não informado', fonte: fonteEmUso() });

            iframeYT.src = montarUrl(fonteEmUso()) + '&_=' + Date.now();
        }

        function falhaPlayer(motivo) {
            if (emFalha) return;

            console.warn('[Painel institucional] player indisponível:', motivo);
            logDiag('FALHA DO PLAYER', { motivo: motivo, fonte: fonteEmUso() });

            if (!usandoReserva && reservaPara(fonteAtual())) {
                usandoReserva = true;
                recarregarPlayer('tentativa com vídeo reserva');
                return;
            }

            emFalha = true;
            if (timeoutRetorno) clearTimeout(timeoutRetorno);
            if (overlay) overlay.style.setProperty('display', 'none', 'important');

            setTimeout(function () {
                emFalha = false;
                usandoReserva = false;
                painelVisivel = false;
                recarregarPlayer('recuperação após falha');
                mostrarVideo();
            }, 60000);
        }

        function garantirReproducao() {
            if (emFalha || painelVisivel) return;

            if (estadoPlayer === 2 || estadoPlayer === 5) {
                if (!somBloqueado && document.visibilityState === 'visible' && Date.now() - ultimoUnmute < 3000) {
                    // O Chrome pausa o vídeo quando o som é ligado numa aba em que ninguém
                    // clicou/apertou tecla ainda. Segue mudo até alguém interagir com a tela.
                    somBloqueado = true;
                    logDiag('CHROME BLOQUEOU O SOM — ninguém interagiu com esta aba ainda. ' +
                        'Clique na tela ou aperte OK no controle uma vez.');
                    yt('mute');
                    mostrarAvisoSom(true);
                }
                if (DEPURAR) console.log('[Painel] vídeo pausado: retomando');
                yt('playVideo');
            }
        }

        function verificarAtraso() {
            if (!MAX_ATRASO_SEG || emFalha || usandoReserva || estadoPlayer !== 1 || duracaoAtual <= 0) return;

            const agora = Date.now();

            if (!duracaoAnteriorTs) {
                duracaoAnterior = duracaoAtual;
                duracaoAnteriorTs = agora;
            } else if (agora - duracaoAnteriorTs >= 100000) {
                ehLive = (duracaoAtual - duracaoAnterior) >= 30;
                duracaoAnterior = duracaoAtual;
                duracaoAnteriorTs = agora;
            }

            const atraso = duracaoAtual - tempoAtual;
            if (!ehLive) return;

            if (atraso > MAX_ATRASO_SEG && agora - ultimoSalto > 30000) {
                ultimoSalto = agora;
                yt('seekTo', [duracaoAtual, true]);

                setTimeout(function () {
                    if (ehLive && !emFalha && !painelVisivel && duracaoAtual - tempoAtual > MAX_ATRASO_SEG) {
                        recarregarPlayer('correção de atraso da live');
                        ultimoSalto = Date.now() + 5 * 60 * 1000;
                    }
                }, 6000);
            }
        }

        // --------------------------------------------------------
        // Logo
        // --------------------------------------------------------

        function aplicarLogo(base64) {
            const listView = document.querySelector('.list-view') || document.body;
            let img = document.getElementById('logo-clinica');

            if (!img) {
                img = document.createElement('img');
                img.id = 'logo-clinica';
                img.style.cssText =
                    'display:block!important;margin:12px auto!important;' +
                    'width:auto!important;height:auto!important;' +
                    'max-width:' + LOGO_CLINICA_LARGURA + '!important;' +
                    'max-height:' + LOGO_ALTURA_MAXIMA + '!important;' +
                    'object-fit:contain!important;flex-shrink:0!important;';
                listView.appendChild(img);
            }

            img.src = base64;
            try { localStorage.setItem('logo-clinica-base64', base64); } catch (e) {}
        }

        function configurarLogo() {
            if (timeoutRetorno) clearTimeout(timeoutRetorno);
            mostrarPainel();

            const caixa = document.createElement('div');
            caixa.style.cssText =
                'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:2147483647;' +
                'display:flex;align-items:center;justify-content:center;font-family:sans-serif;';
            caixa.innerHTML =
                '<div style="background:#222;padding:24px;border-radius:12px;width:380px;color:white;text-align:center;">' +
                '<h3 style="margin-top:0">Logo da Clínica</h3>' +
                '<input id="logo-file" type="file" accept="image/*" style="margin:16px 0">' +
                '<div style="display:flex;gap:8px;justify-content:center;">' +
                '<button id="logo-cancelar" style="padding:6px 12px;background:#555;color:white;border:none;border-radius:4px;cursor:pointer">Cancelar</button>' +
                '<button id="logo-aplicar" style="padding:6px 12px;background:#2563eb;color:white;border:none;border-radius:4px;cursor:pointer" disabled>Salvar</button>' +
                '</div></div>';
            document.body.appendChild(caixa);

            let selecionado = null;
            const btnAplicar = document.getElementById('logo-aplicar');

            document.getElementById('logo-file').onchange = function (e) {
                const file = e.target.files[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = function (ev) { selecionado = ev.target.result; btnAplicar.disabled = false; };
                reader.readAsDataURL(file);
            };
            document.getElementById('logo-cancelar').onclick = function () { caixa.remove(); mostrarVideo(); };
            btnAplicar.onclick = function () {
                if (selecionado) aplicarLogo(selecionado);
                caixa.remove();
                mostrarVideo();
            };
        }

        // --------------------------------------------------------
        // Montagem
        // --------------------------------------------------------

        overlay = document.createElement('div');
        overlay.id = 'container-fullscreen-video';
        overlay.style.cssText =
            'position:fixed!important;inset:0!important;z-index:2147483000!important;' +
            'background:black!important;overflow:hidden!important;';

        iframeYT = document.createElement('iframe');
        iframeYT.id = 'yt-iframe';
        iframeYT.src = montarUrl(fonteEmUso());
        iframeYT.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
        iframeYT.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        iframeYT.allowFullscreen = true;
        iframeYT.style.cssText =
            'position:absolute!important;top:50%!important;left:50%!important;' +
            'width:177.78vh!important;height:100vh!important;min-width:100vw!important;' +
            'transform:translate(-50%,-50%)!important;border:none!important;';

        overlay.appendChild(iframeYT);
        document.body.appendChild(overlay);

        criarChamadorEmbutido();

        // Comunicação com o YouTube
        function pedirAvisos() {
            try {
                iframeYT.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
                ['onReady', 'onStateChange', 'onError'].forEach(function (evento) {
                    iframeYT.contentWindow.postMessage(
                        JSON.stringify({ event: 'command', func: 'addEventListener', args: [evento] }), '*');
                });
            } catch (e) {}
        }

        iframeYT.addEventListener('load', function () {
            const idAtual = playerLoadId;

            // O player pode demorar a ficar pronto: insiste no registro até ele responder.
            pedirAvisos();
            let insistencias = 0;
            const insistir = setInterval(function () {
                if (idAtual !== playerLoadId || playerOk || ++insistencias > 12) {
                    clearInterval(insistir);
                    return;
                }
                pedirAvisos();
            }, 2000);

            if (SOM_SEMPRE_LIGADO) setTimeout(garantirSom, 2500);
            else if (!mutado && !painelVisivel) setTimeout(function () { yt('unMute'); }, 2500);

            if (playerWatchdog) clearTimeout(playerWatchdog);
            playerWatchdog = setTimeout(function () {
                if (idAtual !== playerLoadId) return;
                if (!playerOk) falhaPlayer('sem resposta do player em ' + ESPERA_PLAYER_MS + ' ms');
            }, ESPERA_PLAYER_MS);
        });

        window.addEventListener('message', function (e) {
            if (e.origin !== 'https://www.youtube.com') return;
            if (!iframeYT || e.source !== iframeYT.contentWindow) return;

            let d = e.data;
            try { if (typeof d === 'string') d = JSON.parse(d); } catch (err) { return; }
            if (!d || typeof d !== 'object') return;

            if (!playerOk) logDiag('YOUTUBE RESPONDEU', { evento: d.event });
            playerOk = true;

            if (playerWatchdog) { clearTimeout(playerWatchdog); playerWatchdog = null; }

            if (d.event === 'onError') { falhaPlayer('erro do YouTube ' + d.info); return; }

            if (d.event === 'onStateChange' && typeof d.info === 'number') {
                estadoPlayer = d.info;
                if (d.info === 2) garantirReproducao();
            }

            if (d.event === 'infoDelivery' && d.info) {
                if (typeof d.info.currentTime === 'number') tempoAtual = d.info.currentTime;
                if (typeof d.info.duration === 'number') duracaoAtual = d.info.duration;
                if (typeof d.info.playerState === 'number') estadoPlayer = d.info.playerState;

                if (typeof d.info.volume === 'number') {
                    volumeReal = d.info.volume;
                    if (volumeAlvo !== null) {
                        if (volumeReal === volumeAlvo) {
                            volumeAplicado = true;
                        } else if (volumeAplicado && !painelVisivel &&
                            document.activeElement === iframeYT &&
                            Date.now() - ultimoSetVolume > 3000 && volumeReal >= 0) {
                            volumeAlvo = volumeReal;
                            if (DEPURAR) console.log('[Painel] volume escolhido: ' + volumeAlvo);
                        }
                    }
                }
                if (typeof d.info.muted === 'boolean') mudoReal = d.info.muted;
            }

            if (painelVisivel || Date.now() < ignorarInfoAte) return;
            if (d.event === 'infoDelivery' && d.info && typeof d.info.muted === 'boolean') mutado = d.info.muted;
        });

        // Detecção da chamada na própria página (Amigo, ou chamador avulso)
        const marcarRedim = function () { ignorarAteRedim = Date.now() + 2500; };
        window.addEventListener('resize', marcarRedim);
        document.addEventListener('fullscreenchange', marcarRedim);

        instalarDetectorAudio(
            function (origem) { aoTocaPainel(origem, 'local'); },
            function () { return Date.now() < ignorarAteRedim; }
        );

        if (DETECTAR_POR_TEXTO) {
            instalarDetectorTexto(
                function (origem) { aoTocaPainel(origem, 'local'); },
                function () { return [overlay, chamadorBox]; }
            );
        }

        // Chamador do MedClinic aberto direto (TV separada): destrava o som também.
        if (EH_CHAMADOR) destravarSomChamador();

        // Caixa de código do Amigo
        setInterval(function () {
            if (promptAmigoAberto()) {
                if (overlayVisivel()) {
                    logDiag('CAIXA DE CÓDIGO DO AMIGO ABERTA — vídeo escondido até fechar');
                    if (timeoutRetorno) clearTimeout(timeoutRetorno);
                    mostrarPainel();
                }
                aguardandoPrompt = true;
            } else if (aguardandoPrompt) {
                aguardandoPrompt = false;
                if (timeoutRetorno) clearTimeout(timeoutRetorno);
                timeoutRetorno = setTimeout(mostrarVideo, 3000);
            }
        }, 1000);

        // Atalhos
        document.addEventListener('keydown', function (e) {
            if (!e.ctrlKey || !e.shiftKey) return;
            const k = e.key.toLowerCase();

            if (k === 'v') {
                e.preventDefault();
                if (timeoutRetorno) clearTimeout(timeoutRetorno);
                if (painelVisivel) mostrarVideo(); else { esconderChamador(); mostrarPainel(); }
            } else if (k === 'l') {
                e.preventDefault();
                configurarLogo();
            } else if (k === 'u') {
                e.preventDefault();
                trocarFonte();
            } else if (k === 'c') {
                e.preventDefault();
                aoTocaPainel('teste manual (Ctrl+Shift+C)', 'medclinic');
            } else if (k === 'k') {
                e.preventDefault();
                trocarChamador();
            }
        });

        // Logo salva
        let logoSalva = null;
        try { logoSalva = localStorage.getItem('logo-clinica-base64'); } catch (e) {}
        if (logoSalva) {
            setTimeout(function () { aplicarLogo(logoSalva); }, 1500);
            let debLogo;
            new MutationObserver(function () {
                clearTimeout(debLogo);
                debLogo = setTimeout(function () {
                    if (!document.getElementById('logo-clinica')) aplicarLogo(logoSalva);
                }, 600);
            }).observe(document.body, { childList: true, subtree: true });
        }

        // Timers
        setTimeout(function () { checarFonteRemota('consulta inicial'); }, 2000);
        setInterval(function () { checarFonteRemota('timer'); }, CHECAR_FONTE_MS);

        if (ATUALIZAR_VIDEO_MIN) {
            setInterval(function () {
                if (emFalha || painelVisivel) return;
                usandoReserva = false;
                somBloqueado = false;
                recarregarPlayer('atualização periódica');
            }, ATUALIZAR_VIDEO_MIN * 60 * 1000);
        }

        setInterval(verificarAtraso, CHECAR_ATRASO_MS);
        setInterval(garantirReproducao, 3000);

        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState !== 'visible') return;
            checarFonteRemota('retorno à aba');
            if (emFalha) return;
            if (!painelVisivel) {
                yt('playVideo');
                if (SOM_SEMPRE_LIGADO) garantirSom(0, true);
            }
            setTimeout(verificarAtraso, 3000);
        });

        window.addEventListener('focus', function () {
            checarFonteRemota('focus');
            if (SOM_SEMPRE_LIGADO && !painelVisivel) garantirSom(0, true);
        });

        window.addEventListener('online', function () { checarFonteRemota('online'); });

        // Liberação de som
        const liberarSom = function () {
            mostrarAvisoSom(false);
            if (!somBloqueado) return;
            somBloqueado = false;
            if (!painelVisivel) setTimeout(garantirSom, 300);
        };
        document.addEventListener('pointerdown', liberarSom, true);
        document.addEventListener('keydown', liberarSom, true);

        // Clique dentro do vídeo não chega ao document, mas ativa a página: confere a cada 1 s.
        let jaAtivada = !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
        setInterval(function () {
            const ativa = !!(navigator.userActivation && navigator.userActivation.hasBeenActive);
            if (ativa && !jaAtivada) {
                jaAtivada = true;
                logDiag('ABA ATIVADA PELO USUÁRIO — som liberado');
                liberarSom();
            }
        }, 1000);

        logDiag('PAINEL INICIADO', {
            pagina: EH_AMIGO ? 'Amigo' : 'MedClinic (chamador avulso)',
            chamadorEmbutido: !!chamadorBox,
            fonteInicial: fonteAtual()
        });
    }

    // ============================================================
    // INÍCIO
    // ============================================================

    try {
        if (MODO === 'totem') {
            // Totem é a tela de "Retirar Senha": vídeo por cima atrapalharia o paciente.
            logDiag('TOTEM — script não atua nesta tela');
        } else if (MODO === 'detector') {
            iniciarDetector();
        } else if (MODO === 'painel') {
            iniciarPainel();
        }
    } catch (erro) {
        console.error('[Painel institucional] falha ao iniciar:', erro);
        const ov = document.getElementById('container-fullscreen-video');
        if (ov) ov.remove();
    }

})();
