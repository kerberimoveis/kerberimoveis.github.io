import {
    INTERVALO_ATUALIZACAO_MS,
    INTERVALO_TROCA_PAINEL_MS,
    SUPABASE_CONFIG
} from './config.js';
import { carregarDocumentacoes, carregarDocumentacoesCache, carregarPlanilhas, carregarPlanilhasCache, normalizarDados } from './data.js';
import { agregarSomandoQuantidade, agregarSomandoValor, ehSemNome, exibirRanking, formatarMoedaBRL } from './ranking.js';
import { mostrarPainel, proximoPainel } from './panels.js';

const $ = id => document.getElementById(id);
const setText = (id, text) => { const elemento = $(id); if (elemento && elemento.textContent !== String(text)) elemento.textContent = text; };
const hide = id => { const elemento = $(id); if (elemento) { elemento.hidden = true; elemento.style.display = 'none'; } };
const show = id => { const elemento = $(id); if (elemento) { elemento.hidden = false; elemento.style.display = 'block'; } };

const PLACEHOLDER_PATH = 'LOGOS/PLACEHOLDER%20LOGO.webp';

function aplicarFallbackImagem(elemento, src, tipo = 'img', fallback = PLACEHOLDER_PATH, ajustarPlaceholder = false) {
    if (!elemento) return;

    const fonte = (src || '').trim();
    const urlFinal = fonte ? src : fallback;

    if (tipo === 'background') {
        const aplicar = () => {
            elemento.style.backgroundImage = `url('${urlFinal}')`;
            elemento.classList.toggle('placeholder-fit', ajustarPlaceholder && urlFinal === fallback);
        };

        aplicar();

        const teste = new Image();
        teste.onload = aplicar;
        teste.onerror = () => {
            elemento.style.backgroundImage = `url('${fallback}')`;
            elemento.classList.toggle('placeholder-fit', ajustarPlaceholder);
        };
        teste.src = urlFinal;
        return;
    }

    elemento.onerror = () => {
        elemento.onerror = null;
        elemento.src = fallback;
    };
    elemento.src = urlFinal;
}

let paginaCongelada = false;
let painelAtual = 'corretores';
let intervaloAtualizacao = null;
let intervaloTrocaPainel = null;
let intervaloSincronizacaoPainelGlobal = null;
let filaGravacaoPainelGlobal = Promise.resolve();
let comandoLocal = false;
let textoIndicadorCongelamento = 'Modo teste';
let painelGlobalAtual = 'corretores';
let timestampPainelGlobal = 0;
let navegacaoLocalDesincronizada = false;
let liderTrocaAutomatica = false;
let realtimeInscrito = false;
let assinaturaPresenca = '';
const DEVICE_ID = `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const supabaseClient = window.supabase?.createClient(
    SUPABASE_CONFIG.url,
    SUPABASE_CONFIG.anonKey
);
const channel = supabaseClient?.channel('ranking-updates', { config: { presence: { key: DEVICE_ID } } });

function ajustarEscala() {
    const container = $('main-container');
    if (!container) return;
    const escalaX = window.innerWidth / 1920;
    const escalaY = window.innerHeight / 1080;
    container.style.transform = `scale(${escalaX}, ${escalaY})`;
}

function renderizarTop3Item(posicao, item) {
    const foto = $(`photo-${posicao}`);
    const nome = $(`name-${posicao}`);
    const valor = $(`score-${posicao}`);
    if (nome) nome.textContent = item?.nome || 'N/A';
    if (valor) valor.textContent = item?.valorTexto || '-';
    if (foto) {
        const fonte = item?.foto?.trim() ? `FOTOS/${encodeURIComponent(item.foto.trim()).replace(/\.(?:png|jpe?g)$/i, '.webp')}` : PLACEHOLDER_PATH;
        aplicarFallbackImagem(foto, fonte, 'background', PLACEHOLDER_PATH, true);
    }
}

function exibirFotosRankingVendas(vendas) {
    const top3 = agregarSomandoQuantidade(vendas)
        .filter(item => item.vgv > 0)
        .sort((a, b) => b.vgv - a.vgv || a.nome.localeCompare(b.nome, 'pt-BR'));
    for (let indice = 0; indice < 3; indice += 1) {
        const item = top3[indice];
        const foto = $(`sales-photo-${indice + 1}`);
        const nome = $(`sales-name-${indice + 1}`);
        const score = $(`sales-score-${indice + 1}`);
        if (foto) {
            const fonte = item?.foto ? `LOGOS/${encodeURIComponent(item.foto).replace(/\.(?:png|jpe?g)$/i, '.webp')}` : PLACEHOLDER_PATH;
            aplicarFallbackImagem(foto, fonte, 'background', PLACEHOLDER_PATH, true);
        }
        if (nome) nome.textContent = item?.nome || 'N/A';
        if (score) {
            score.replaceChildren();
            if (item) {
                if (item.quantidade > 0) {
                    const vendasElemento = document.createElement('span');
                    vendasElemento.className = 'score-vendas';
                    vendasElemento.textContent = `${item.quantidade} ${item.quantidade === 1 ? 'venda' : 'vendas'}`;
                    score.append(vendasElemento);
                }
                if (item.vgv > 0) {
                    const vgvElemento = document.createElement('span');
                    vgvElemento.className = 'score-vgv';
                    vgvElemento.textContent = formatarMoedaBRL(item.vgv);
                    score.append(vgvElemento);
                }
            } else score.textContent = '0';
        }
    }
}

function aplicarFotoDocumentacao(elemento, nomeArquivo) {
    if (!elemento) return;
    const nomeBase = (nomeArquivo || '').trim();
    if (elemento.dataset.fotoDocumentacao === nomeBase) return;
    elemento.dataset.fotoDocumentacao = nomeBase;
    if (!nomeBase) {
        aplicarFallbackImagem(elemento, PLACEHOLDER_PATH, 'background', PLACEHOLDER_PATH, true);
        return;
    }
    const temExtensao = /\.(?:png|jpe?g|webp)$/i.test(nomeBase);
    const semExtensao = nomeBase.replace(/\.(?:png|jpe?g|webp)$/i, '');
    const nomes = [...new Set([semExtensao, semExtensao.toUpperCase(), semExtensao.toLocaleLowerCase('pt-BR')])];
    const extensoes = temExtensao ? ['.webp', '', '.png', '.jpg', '.jpeg'] : ['.webp', '.png', '.jpg', '.jpeg'];
    const candidatos = [...new Set(nomes.flatMap(nome => extensoes.map(ext => `FOTOS/${encodeURIComponent(nome + ext)}`)))];
    let indice = 0;
    const tentarProxima = () => {
        if (indice >= candidatos.length) {
            elemento.style.backgroundImage = `url('${PLACEHOLDER_PATH}')`;
            elemento.classList.add('placeholder-fit');
            return;
        }
        const imagem = new Image();
        const fonte = candidatos[indice++];
        imagem.onload = () => {
            elemento.style.backgroundImage = `url('${fonte}')`;
            elemento.classList.remove('placeholder-fit');
        };
        imagem.onerror = tentarProxima;
        imagem.src = fonte;
    };
    tentarProxima();
}

function normalizarNomeCorretor(nome) {
    return String(nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLocaleUpperCase('pt-BR')
        .replace(/[^A-Z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizarEquipeDocumentacao(equipe) {
    const equipeNormalizada = normalizarNomeCorretor(equipe);
    return equipeNormalizada === 'PERSAS' ? 'PERSA' : equipeNormalizada;
}

function extrairSobrenomeNormalizado(nome) {
    const particulas = new Set(['DA', 'DAS', 'DE', 'DO', 'DOS', 'E']);
    const sobrenomes = normalizarNomeCorretor(nome)
        .split(' ')
        .filter(token => token && !particulas.has(token));
    return sobrenomes.length > 1 ? sobrenomes[sobrenomes.length - 1] : '';
}

function localizarNomeNaTabelaVGV(nomeCompleto, equipeCVCRM, vendas) {
    const nomeNormalizadoCVCRM = normalizarNomeCorretor(nomeCompleto);
    const primeiroNomeCVCRM = nomeNormalizadoCVCRM.split(' ')[0];
    const sobrenomeCVCRM = extrairSobrenomeNormalizado(nomeCompleto);
    const equipeNormalizada = normalizarEquipeDocumentacao(equipeCVCRM);
    if (!primeiroNomeCVCRM || !equipeNormalizada) return null;

    const candidatos = new Map();

    (vendas || []).forEach(item => {
        if (normalizarEquipeDocumentacao(item.time) !== equipeNormalizada) return;

        const nomePlanilha = normalizarNomeCorretor(item.nome);
        const primeiroNomePlanilha = nomePlanilha.split(' ')[0];
        if (primeiroNomePlanilha !== primeiroNomeCVCRM) return;

        // Agrupa linhas repetidas da mesma pessoa na planilha.
        if (!candidatos.has(nomePlanilha)) candidatos.set(nomePlanilha, item);
    });

    if (candidatos.size === 1) return [...candidatos.values()][0];
    if (!sobrenomeCVCRM) return null;

    // Se houver homônimos, usa o sobrenome para selecionar o cadastro correto.
    const correspondencias = [...candidatos.entries()].filter(([nomePlanilha]) =>
        extrairSobrenomeNormalizado(nomePlanilha) === sobrenomeCVCRM
    );

    return correspondencias.length === 1 ? correspondencias[0][1] : null;
}

function aplicarFotosDaTabelaVGV(documentacoes, vendas) {
    return (documentacoes || []).map(item => {
        const correspondente = localizarNomeNaTabelaVGV(item.nome, item.equipe, vendas);
        return {
            ...item,
            // O nome oficial exibido permanece sendo o recebido do CVCRM.
            // A planilha da equipe é consultada somente para localizar a foto.
            foto: correspondente?.foto || ''
        };
    });
}

function ajustarTamanhoNomeDocumentacao(nome) {
    if (!nome || !nome.isConnected || nome.clientWidth <= 0) return;
    nome.style.fontSize = '';
    let tamanhoFonte = Number.parseFloat(getComputedStyle(nome).fontSize) || 24;
    while (nome.scrollWidth > nome.clientWidth && tamanhoFonte > 10) {
        tamanhoFonte -= 1;
        nome.style.fontSize = `${tamanhoFonte}px`;
    }
}

function ajustarNomesTop3Documentacoes() {
    const executarAjuste = () => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                for (let indice = 1; indice <= 3; indice += 1) {
                    ajustarTamanhoNomeDocumentacao($(`documentacao-name-${indice}`));
                }
            });
        });
    };

    if (document.fonts?.ready) {
        document.fonts.ready.then(executarAjuste);
    } else {
        executarAjuste();
    }
}

function exibirTop3Documentacoes(documentacoes) {
    const top3 = documentacoes
        .filter(item => item.quantidade > 0 && !ehSemNome(item.nome))
        .sort((a, b) => b.quantidade - a.quantidade
            || b.aprovacoesTotal - a.aprovacoesTotal
            || b.aprovacoesComCondicao - a.aprovacoesComCondicao
            || a.nome.localeCompare(b.nome, 'pt-BR'))
        .slice(0, 3);

    for (let indice = 0; indice < 3; indice += 1) {
        const item = top3[indice];
        const foto = $(`documentacao-photo-${indice + 1}`);
        const nome = $(`documentacao-name-${indice + 1}`);
        const score = $(`documentacao-score-${indice + 1}`);
        if (foto) {
            aplicarFotoDocumentacao(foto, item?.foto || '');
        }
        if (nome) {
            nome.textContent = String(item?.nome || '-').toLocaleUpperCase('pt-BR');
            nome.style.fontSize = '';
        }
        if (score) score.textContent = item ? `${item.quantidade} ${item.quantidade === 1 ? 'DOCUMENTAÇÃO' : 'DOCUMENTAÇÕES'}` : '0';
    }

    // Se o painel estiver oculto, o ajuste será repetido quando ele for exibido.
    ajustarNomesTop3Documentacoes();
}

function renderizarDados(dados, documentacoes, vendasPorTime) {
    const corretores = agregarSomandoValor(dados.corretores)
        .filter(item => item.valor > 0)
        .sort((a, b) => b.valor - a.valor);
    for (let indice = 0; indice < 3; indice += 1) {
        const item = corretores[indice];
        renderizarTop3Item(indice + 1, item && {
            nome: item.nome,
            valorTexto: formatarMoedaBRL(item.valor),
            foto: item.foto
        });
    }

    dados.vgv.forEach((valor, indice) => setText(`vgv-total-${indice + 1}`, formatarMoedaBRL(valor)));
    const cefTotal = dados.cef.reduce((total, valor) => total + valor, 0);
    setText('cef-total', formatarMoedaBRL(cefTotal));

    const totaisPorEquipe = new Map();
    dados.vendas.forEach(item => totaisPorEquipe.set(item.time, (totaisPorEquipe.get(item.time) || 0) + (Number(item.quantidade) || 0)));
    const vendasPorPlanilha = dados.planilhas.map(planilha => totaisPorEquipe.get(planilha.time) || 0);
    vendasPorPlanilha.forEach((total, indice) => {
        setText(`sales-qty-total-${indice + 1}`, `${total} ${total === 1 ? 'Venda' : 'Vendas'}`);
    });
    const totalVendas = vendasPorPlanilha.reduce((total, valor) => total + valor, 0);
    setText('sales-total-value', `${totalVendas} ${totalVendas === 1 ? 'Venda' : 'Vendas'}`);

    exibirFotosRankingVendas(dados.vendas);
    exibirTop3Documentacoes(aplicarFotosDaTabelaVGV(documentacoes, dados.corretores));
    setText('documentacao-time-total-1', `${vendasPorTime.ESPARTA || 0} ${vendasPorTime.ESPARTA === 1 ? 'DOCUMENTAÇÃO' : 'DOCUMENTAÇÕES'}`);
    setText('documentacao-time-total-2', `${vendasPorTime.PERSA || 0} ${vendasPorTime.PERSA === 1 ? 'DOCUMENTAÇÃO' : 'DOCUMENTAÇÕES'}`);
    setText('documentacao-time-total-3', `${vendasPorTime.CELTA || 0} ${vendasPorTime.CELTA === 1 ? 'DOCUMENTAÇÃO' : 'DOCUMENTAÇÕES'}`);
    setText('documentacao-time-total-4', `${vendasPorTime.ULTRAS || 0} ${vendasPorTime.ULTRAS === 1 ? 'DOCUMENTAÇÃO' : 'DOCUMENTAÇÕES'}`);
    exibirRanking(agregarSomandoQuantidade(dados.vendas), {
        listId: 'ranking-list-construtoras',
        containerId: 'sales-ranking-container-construtoras',
        campoOrdenacao: 'vgv',
        formatarExibicao: item => item.quantidade > 0
            ? `${item.quantidade} ${item.quantidade === 1 ? 'Venda' : 'Vendas'}`
            : '',
        itensPorColuna: 9,
        posicaoEsquerda: 160
    });
    exibirRanking(agregarSomandoValor(dados.corretores), {
        listId: 'corretores-ranking-list',
        containerId: 'corretores-ranking-container',
        campoOrdenacao: 'valor',
        formatarExibicao: item => item.valor > 0 ? formatarMoedaBRL(item.valor) : '',
        itensPorColuna: 9
    });
}

let atualizacaoEmAndamento = null;
let dadosJaExibidos = false;
let assinaturaPlanilhasProcessadas = '';
let dadosNormalizadosEmCache = null;
let assinaturaRenderizada = '';

function criarAssinatura(valor) {
    const texto = typeof valor === 'string' ? valor : JSON.stringify(valor);
    let hash = 2166136261;
    for (let indice = 0; indice < texto.length; indice += 1) {
        hash ^= texto.charCodeAt(indice);
        hash = Math.imul(hash, 16777619);
    }
    return `${texto.length}-${(hash >>> 0).toString(16)}`;
}

function obterDadosNormalizados(planilhas) {
    const assinatura = criarAssinatura(planilhas.map(item => `${item.id}:${item.texto || ''}`).join('|'));
    if (assinatura !== assinaturaPlanilhasProcessadas) {
        dadosNormalizadosEmCache = normalizarDados(planilhas);
        assinaturaPlanilhasProcessadas = assinatura;
    }
    return dadosNormalizadosEmCache;
}

function atualizarStatusPlanilhas(planilhas) {
    const planilhasComErro = planilhas.filter(item => item.origem === 'erro');
    const planilhasEmCache = planilhas.filter(item => item.origem === 'cache');
    if (planilhasComErro.length) {
        const equipesIndisponiveis = planilhasComErro.map(item => item.time).join(', ');
        const avisoCache = planilhasEmCache.length ? ` ${planilhasEmCache.length} equipe(s) exibida(s) com dados salvos.` : '';
        setText('data-status', `Dados incompletos: ${equipesIndisponiveis} sem dados disponíveis.${avisoCache}`);
    } else if (planilhasEmCache.length) {
        setText('data-status', 'Exibindo dados salvos; tentando reconectar');
    } else {
        setText('data-status', '');
    }
}

function exibirResultado(planilhas, documentacoes) {
    const dados = obterDadosNormalizados(planilhas);
    const assinatura = criarAssinatura(JSON.stringify({
        planilhas: planilhas.map(item => [item.id, item.texto || '']),
        documentacoes: documentacoes.documentacoes,
        vendasPorTime: documentacoes.vendasPorTime
    }));
    if (assinatura !== assinaturaRenderizada) {
        renderizarDados(dados, documentacoes.documentacoes, documentacoes.vendasPorTime);
        assinaturaRenderizada = assinatura;
    }
    dadosJaExibidos = true;
    hide('loading');
    hide('error');
    mostrarPainelAtual();
    atualizarStatusPlanilhas(planilhas);
}

async function carregarTop3() {
    if (paginaCongelada) return;
    if (atualizacaoEmAndamento) return atualizacaoEmAndamento;

    atualizacaoEmAndamento = (async () => {
        let planilhasAtuais = carregarPlanilhasCache();
        let documentacoesAtuais = carregarDocumentacoesCache() || {
            documentacoes: [], vendasPorTime: {}, mesReferencia: '', totalDocumentacoesValidas: 0
        };

        if (!dadosJaExibidos && planilhasAtuais.some(item => item.texto)) {
            exibirResultado(planilhasAtuais, documentacoesAtuais);
        }

        // Cada equipe atualiza a tela assim que sua planilha responde; o Supabase segue em paralelo.
        const tarefaPlanilhas = carregarPlanilhas(itemAtualizado => {
            planilhasAtuais = planilhasAtuais.map(item => item.id === itemAtualizado.id ? itemAtualizado : item);
            if (planilhasAtuais.some(item => item.texto)) exibirResultado(planilhasAtuais, documentacoesAtuais);
        });

        const tarefaDocumentacoes = carregarDocumentacoes().then(resultado => {
            documentacoesAtuais = resultado;
            if (planilhasAtuais.some(item => item.texto)) exibirResultado(planilhasAtuais, documentacoesAtuais);
            return resultado;
        });

        const resultados = await Promise.allSettled([tarefaPlanilhas, tarefaDocumentacoes]);
        if (resultados[0].status === 'rejected') {
            if (!dadosJaExibidos) {
                hide('loading');
                setText('error', 'Não foi possível carregar os dados. Tentando novamente...');
                show('error');
            } else {
                setText('data-status', 'Não foi possível atualizar; exibindo os últimos dados válidos.');
            }
        }
    })().catch(error => {
        console.error('Falha ao atualizar os dados; mantendo o último resultado válido.', error);
        if (!dadosJaExibidos) {
            hide('loading');
            setText('error', 'Não foi possível carregar os dados. Tentando novamente...');
            show('error');
        }
    }).finally(() => { atualizacaoEmAndamento = null; });

    return atualizacaoEmAndamento;
}

function atualizarIndicadorCongelamento() {
    const indicador = $('freeze-indicator');
    if (!indicador) return;
    indicador.classList.toggle('active', paginaCongelada && comandoLocal);
    indicador.textContent = paginaCongelada && comandoLocal ? textoIndicadorCongelamento : '';
}
function definirCongelamento(congelado, local) {
    const novoEstado = Boolean(congelado);
    if (paginaCongelada === novoEstado) {
        if (local) comandoLocal = true;
        atualizarIndicadorCongelamento();
        return;
    }

    paginaCongelada = novoEstado;
    comandoLocal = local;
    textoIndicadorCongelamento = 'Congelado';
    atualizarIndicadorCongelamento();

    if (paginaCongelada) {
        clearInterval(intervaloAtualizacao);
        clearInterval(intervaloTrocaPainel);
        intervaloAtualizacao = null;
        intervaloTrocaPainel = null;
    } else {
        iniciarAtualizacaoAutomatica();
        iniciarTrocaAutomaticaPainel();
    }
}

function alternarCongelamento(local) {
    definirCongelamento(!paginaCongelada, local);
}
function mostrarPainelAtual() {
    mostrarPainel(painelAtual);
    if (painelAtual === 'top3Corretores') ajustarNomesTop3Documentacoes();
}

function alternarPainelLocal() {
    painelAtual = proximoPainel(painelAtual);
    navegacaoLocalDesincronizada = true;
    mostrarPainelAtual();
}

async function salvarPainelGlobalBanco(painel, timestamp) {
    if (!supabaseClient) return;

    const atualizadoEm = new Date(timestamp).toISOString();
    const gravacao = async () => {
        // A condição no UPDATE impede uma gravação antiga de sobrescrever
        // um estado mais recente salvo por outro dispositivo.
        const { data, error } = await supabaseClient
            .from('painel_global')
            .update({
                painel,
                atualizado_em: atualizadoEm,
                dispositivo_id: DEVICE_ID
            })
            .eq('id', 1)
            .lt('atualizado_em', atualizadoEm)
            .select('painel, atualizado_em, dispositivo_id');

        if (error) throw error;
        if (!data?.length) await sincronizarPainelGlobalBanco();
    };

    // Mantém a ordem das gravações feitas nesta mesma tela.
    filaGravacaoPainelGlobal = filaGravacaoPainelGlobal
        .catch(() => {})
        .then(gravacao);
    return filaGravacaoPainelGlobal;
}

async function sincronizarPainelGlobalBanco() {
    if (!supabaseClient) return;
    const { data, error } = await supabaseClient
        .from('painel_global')
        .select('painel, atualizado_em, dispositivo_id')
        .eq('id', 1)
        .maybeSingle();
    if (error) {
        console.warn('Não foi possível consultar o painel global salvo:', error);
        return;
    }
    if (!data || !['corretores', 'rankingCorretores', 'top3Corretores', 'construtoras', 'horarios'].includes(data.painel)) return;
    const timestamp = Date.parse(data.atualizado_em) || 0;
    const solicitacaoAtualizacao = String(data.dispositivo_id || '').startsWith('refresh:')
        && timestamp > timestampPainelGlobal;

    if (timestamp > timestampPainelGlobal) {
        aplicarEstadoGlobalRecebido({ panel: data.painel, updatedAt: timestamp, fromId: data.dispositivo_id });
    }

    // Fallback ao Broadcast: os dispositivos detectam o pedido pela consulta periódica.
    if (solicitacaoAtualizacao) carregarTop3();
}

function iniciarSincronizacaoPainelGlobal() {
    clearInterval(intervaloSincronizacaoPainelGlobal);
    if (!supabaseClient) return;
    intervaloSincronizacaoPainelGlobal = setInterval(sincronizarPainelGlobalBanco, 5000);
}

async function registrarPainelGlobal(painel, timestamp = Date.now(), transmitir = true) {
    if (!['corretores', 'rankingCorretores', 'top3Corretores', 'construtoras', 'horarios'].includes(painel)) return;
    painelGlobalAtual = painel;
    timestampPainelGlobal = Math.max(timestampPainelGlobal, timestamp);
    painelAtual = painel;
    navegacaoLocalDesincronizada = false;
    mostrarPainelAtual();

    const estado = {
        deviceId: DEVICE_ID,
        panel: painelGlobalAtual,
        updatedAt: timestampPainelGlobal
    };

    if (transmitir && supabaseClient) {
        try {
            await salvarPainelGlobalBanco(painelGlobalAtual, timestampPainelGlobal);
        } catch (error) {
            console.warn('Não foi possível salvar o painel global no banco:', error);
        }
    }
    if (channel && realtimeInscrito) {
        await atualizarPresencaPainel();
    }
    if (transmitir && channel) {
        const resultado = await channel.send({
            type: 'broadcast',
            event: 'panel-state',
            payload: { ...estado, fromId: DEVICE_ID }
        });
        if (resultado !== 'ok') {
            console.warn('Não foi possível transmitir o painel global:', resultado);
        }
    }
}

function aplicarEstadoGlobalRecebido(payload) {
    const painel = payload?.panel;
    const timestamp = Number(payload?.updatedAt) || Date.now();
    if (!['corretores', 'rankingCorretores', 'top3Corretores', 'construtoras', 'horarios'].includes(painel)) return;
    if (timestamp <= timestampPainelGlobal) return;
    registrarPainelGlobal(painel, timestamp, false);
}

function obterPresencasAtivas() {
    const estado = channel?.presenceState?.() || {};
    return Object.values(estado).flat().filter(item => item && item.deviceId);
}

async function atualizarPresencaPainel() {
    if (!channel || !realtimeInscrito) return;
    const estado = {
        deviceId: DEVICE_ID,
        panel: painelGlobalAtual,
        updatedAt: timestampPainelGlobal
    };
    const assinatura = JSON.stringify(estado);
    if (assinatura === assinaturaPresenca) return;
    assinaturaPresenca = assinatura;
    await channel.track(estado);
}

function sincronizarPresenca() {
    const presencas = obterPresencasAtivas();
    const estadosValidos = presencas
        .filter(item => ['corretores', 'rankingCorretores', 'top3Corretores', 'construtoras', 'horarios'].includes(item.panel))
        .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)
            || String(a.deviceId).localeCompare(String(b.deviceId)));

    const estadoMaisRecente = estadosValidos[0];
    if (estadoMaisRecente && Number(estadoMaisRecente.updatedAt) > timestampPainelGlobal) {
        painelGlobalAtual = estadoMaisRecente.panel;
        timestampPainelGlobal = Number(estadoMaisRecente.updatedAt);
        if (!navegacaoLocalDesincronizada) {
            painelAtual = painelGlobalAtual;
            mostrarPainelAtual();
        }
    }

    const novoLider = presencas
        .map(item => String(item.deviceId || ''))
        .filter(Boolean)
        .sort()[0] === DEVICE_ID;

    if (novoLider !== liderTrocaAutomatica) {
        liderTrocaAutomatica = novoLider;
        iniciarTrocaAutomaticaPainel();
    }

    atualizarPresencaPainel();
}

function avancarPainelGlobal() {
    const proximo = proximoPainel(painelAtual);
    registrarPainelGlobal(proximo, Math.max(Date.now(), timestampPainelGlobal + 1), true);
}

function iniciarAtualizacaoAutomatica() {
    clearInterval(intervaloAtualizacao);
    intervaloAtualizacao = setInterval(carregarTop3, INTERVALO_ATUALIZACAO_MS);
}
function iniciarTrocaAutomaticaPainel() {
    clearInterval(intervaloTrocaPainel);

    // Com Realtime ativo, somente o líder avança e publica o painel.
    // Sem Realtime, cada tela mantém a rotação local até a conexão retornar.
    if (channel && realtimeInscrito && !liderTrocaAutomatica) return;

    intervaloTrocaPainel = setInterval(() => {
        if (paginaCongelada) return;
        if (channel && realtimeInscrito && !liderTrocaAutomatica) return;

        const proximo = proximoPainel(painelAtual);
        if (channel && realtimeInscrito) {
            registrarPainelGlobal(proximo, Math.max(Date.now(), timestampPainelGlobal + 1), true);
        } else {
            // Não grava no banco durante a indisponibilidade do Realtime:
            // evita que várias telas concorram pelo estado global.
            painelAtual = proximo;
            mostrarPainelAtual();
        }
    }, INTERVALO_TROCA_PAINEL_MS);
}

function configurarRealtime() {
    if (!channel) return;
    channel
        .on('presence', { event: 'sync' }, sincronizarPresenca)
        .on('broadcast', { event: 'refresh-values' }, payload => {
            if (payload.payload?.fromId !== DEVICE_ID) carregarTop3();
        })
        .on('broadcast', { event: 'freeze-state' }, payload => {
            if (payload.payload?.fromId !== DEVICE_ID) {
                definirCongelamento(payload.payload?.frozen, false);
            }
        })
        .on('broadcast', { event: 'panel-state' }, payload => {
            if (payload.payload?.fromId !== DEVICE_ID) aplicarEstadoGlobalRecebido(payload.payload);
        })
        .subscribe(async status => {
            if (status !== 'SUBSCRIBED') {
                realtimeInscrito = false;
                liderTrocaAutomatica = false;
                iniciarTrocaAutomaticaPainel();
                return;
            }
            realtimeInscrito = true;
            assinaturaPresenca = '';
            // Ao reconectar, descarta qualquer rotação temporária local e
            // força a recuperação do estado persistido no banco.
            navegacaoLocalDesincronizada = false;
            timestampPainelGlobal = 0;
            await sincronizarPainelGlobalBanco();
            await atualizarPresencaPainel();
            sincronizarPresenca();
        });
}

function iniciarRadio() {
    const radio = $('radio-antena1');
    if (!radio) return;

    radio.play().catch(() => {
        const retomarReproducao = () => {
            document.removeEventListener('pointerdown', retomarReproducao);
            document.removeEventListener('keydown', retomarReproducao);
            radio.play().catch(() => {});
        };
        document.addEventListener('pointerdown', retomarReproducao, { once: true });
        document.addEventListener('keydown', retomarReproducao, { once: true });
    });
}

window.addEventListener('resize', ajustarEscala);
window.addEventListener('keydown', async event => {
    const tecla = event.key.toLowerCase();
    if (event.shiftKey && tecla === 'r') { event.preventDefault(); carregarTop3(); return; }
    if (event.shiftKey && tecla === 'p') { event.preventDefault(); alternarCongelamento(true); return; }
    if (event.shiftKey && tecla === 'a') { event.preventDefault(); alternarPainelLocal(); return; }
    if ((event.ctrlKey || event.metaKey) && tecla === 'r') {
        event.preventDefault();

        // Atualiza este dispositivo e registra o pedido global no banco.
        const timestamp = Math.max(Date.now(), timestampPainelGlobal + 1);
        if (supabaseClient) {
            const { error } = await supabaseClient
                .from('painel_global')
                .update({
                    painel: painelGlobalAtual,
                    atualizado_em: new Date(timestamp).toISOString(),
                    dispositivo_id: `refresh:${DEVICE_ID}`
                })
                .eq('id', 1);

            if (error) console.warn('Não foi possível registrar a atualização global:', error);
            else timestampPainelGlobal = timestamp;
        }

        carregarTop3();
        if (channel && realtimeInscrito) {
            await channel.send({ type: 'broadcast', event: 'refresh-values', payload: { fromId: DEVICE_ID } });
        }
    }
    if ((event.ctrlKey || event.metaKey) && tecla === 'p') {
        event.preventDefault();
        const congelado = !paginaCongelada;
        definirCongelamento(congelado, true);
        await channel?.send({ type: 'broadcast', event: 'freeze-state', payload: { fromId: DEVICE_ID, frozen: congelado } });
    }
    if ((event.ctrlKey || event.metaKey) && tecla === 'a') {
        event.preventDefault();
        avancarPainelGlobal();
    }
}, true);

// O congelamento é temporário e não persiste após recarregar a página.
paginaCongelada = false;
ajustarEscala();
iniciarRadio();
configurarRealtime();
iniciarSincronizacaoPainelGlobal();

async function iniciarAplicacao() {
    await sincronizarPainelGlobalBanco();
    mostrarPainelAtual();
    if (!paginaCongelada) {
        iniciarAtualizacaoAutomatica();
        iniciarTrocaAutomaticaPainel();
    }
    carregarTop3();
}

iniciarAplicacao();
