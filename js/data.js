import {
    CACHE_PLANILHAS_KEY,
    CACHE_DOCUMENTACOES_KEY,
    RANKING_PUBLICO_URL,
    PLANILHAS,
    TENTATIVAS_FETCH,
    TIME_LOGOS,
    TIMEOUT_FETCH_MS
} from './config.js';

export function detectCsvSeparator(csvText) {
    const primeiraLinha = csvText.split(/\r?\n/)[0] || '';
    const virgulas = (primeiraLinha.match(/,/g) || []).length;
    const pontoEVirgulas = (primeiraLinha.match(/;/g) || []).length;
    return pontoEVirgulas > virgulas ? ';' : ',';
}

export function parseCSVCompleto(csvText, separador) {
    const linhas = [];
    let linhaAtual = [];
    let campoAtual = '';
    let dentroDeAspas = false;

    for (let indice = 0; indice < csvText.length; indice += 1) {
        const caractere = csvText[indice];
        if (dentroDeAspas) {
            if (caractere === '"') {
                if (csvText[indice + 1] === '"') {
                    campoAtual += '"';
                    indice += 1;
                } else {
                    dentroDeAspas = false;
                }
            } else {
                campoAtual += caractere;
            }
            continue;
        }
        if (caractere === '"') dentroDeAspas = true;
        else if (caractere === separador) {
            linhaAtual.push(campoAtual.trim());
            campoAtual = '';
        } else if (caractere === '\n') {
            linhaAtual.push(campoAtual.trim());
            linhas.push(linhaAtual);
            linhaAtual = [];
            campoAtual = '';
        } else if (caractere !== '\r') campoAtual += caractere;
    }

    if (campoAtual.length || linhaAtual.length) {
        linhaAtual.push(campoAtual.trim());
        linhas.push(linhaAtual);
    }
    return linhas;
}

export function limparValorMonetario(valorCru) {
    const valor = String(valorCru || '').trim().replace(/R\$\s?/gi, '');
    if (!valor) return 0;
    const normalizado = valor.includes(',')
        ? valor.replace(/\./g, '').replace(',', '.')
        : valor.replace(/\s/g, '');
    return Number.parseFloat(normalizado) || 0;
}

function forCsvRows(csvText, rowHandler) {
    const separador = detectCsvSeparator(csvText);
    const linhas = parseCSVCompleto(csvText, separador);
    linhas.slice(1).forEach(columns => {
        if (columns.length && columns.some(valor => valor.trim())) rowHandler(columns);
    });
    return separador;
}

function extrairValorDaSegundaLinha(csvText, separador, indiceColuna) {
    const linhas = parseCSVCompleto(csvText, separador);
    return linhas[1]?.[indiceColuna] ? limparValorMonetario(linhas[1][indiceColuna]) : 0;
}

export function csvToArrays(csvText) {
    const itens = [];
    const separador = forCsvRows(csvText, columns => {
        const valorTexto = columns[1] || '0';
        const valorNum = limparValorMonetario(valorTexto);
        if (columns[0] && valorNum !== 0) {
            itens.push({ nome: columns[0], valorTexto, valorNum, foto: columns[2] || '' });
        }
    });
    return { itens, separador };
}

export function csvToCorretoresTodos(csvText, time) {
    const itens = [];
    forCsvRows(csvText, columns => {
        const nome = (columns[0] || '').trim();
        if (!nome) return;
        itens.push({
            nome,
            valorNum: limparValorMonetario(columns[1]),
            time,
            logo: TIME_LOGOS[time] || '',
            foto: (columns[2] || '').trim()
        });
    });
    return itens;
}

export function csvToSalesRanking(csvText, time = '') {
    const itens = [];
    const separador = forCsvRows(csvText, columns => {
        const nome = (columns[4] || '').trim();
        if (!nome) return;
        itens.push({
            nome,
            time,
            quantidade: Number.parseInt(columns[5], 10) || 0,
            foto: (columns[8] || '').trim(),
            vgv: limparValorMonetario(columns[9])
        });
    });
    return { itens, separador };
}

export function csvToDocumentacoes(csvText) {
    const separador = detectCsvSeparator(csvText);
    const linhas = parseCSVCompleto(csvText, separador);
    const nomes = linhas[0] || [];
    const aprovacoesTotal = linhas[2] || [];
    const aprovacoesComCondicao = linhas[3] || [];
    const indiceLinhaQuantidade = linhas.findIndex(linha =>
        (linha[0] || '').trim().toUpperCase() === 'PASTAS OK'
    );
    const quantidades = linhas[indiceLinhaQuantidade >= 0 ? indiceLinhaQuantidade : 13] || [];

    return nomes.reduce((itens, nomeCru, indice) => {
        const nome = (nomeCru || '').trim();
        if (!nome) return itens;
        const quantidadeTexto = (quantidades[indice] || '').trim();
        const quantidade = Number.parseInt(quantidadeTexto.replace(/[^\d-]/g, ''), 10) || 0;
        const aprovacoesTotalTexto = (aprovacoesTotal[indice] || '').trim();
        const aprovacoesComCondicaoTexto = (aprovacoesComCondicao[indice] || '').trim();
        itens.push({
            nome,
            quantidade,
            aprovacoesTotal: Number.parseInt(aprovacoesTotalTexto.replace(/[^\d-]/g, ''), 10) || 0,
            aprovacoesComCondicao: Number.parseInt(aprovacoesComCondicaoTexto.replace(/[^\d-]/g, ''), 10) || 0,
            foto: nome
        });
        return itens;
    }, []);
}

export function csvToVendasPorTime(csvText) {
    const separador = detectCsvSeparator(csvText);
    const linhas = parseCSVCompleto(csvText, separador);
    const cidades = linhas[15] || [];
    const quantidades = linhas[28] || [];
    const cidadesDosTimes = {
        ESPARTA: 'CANOAS',
        PERSA: 'VIAMÃO',
        CELTA: 'PORTO ALEGRE',
        ULTRAS: 'PORTO ALEGRE 2'
    };

    return Object.entries(cidadesDosTimes).reduce((vendas, [time, cidadeEsperada]) => {
        const indice = cidades.findIndex(cidade =>
            (cidade || '').trim().toUpperCase() === cidadeEsperada
        );
        const valor = indice >= 0 ? quantidades[indice] : '';
        vendas[time] = Number.parseInt(String(valor).replace(/[^\d-]/g, ''), 10) || 0;
        return vendas;
    }, {});
}

function lerCache(chave = CACHE_PLANILHAS_KEY) {
    try {
        return JSON.parse(localStorage.getItem(chave) || '{}');
    } catch {
        return {};
    }
}

function salvarCache(cache, chave = CACHE_PLANILHAS_KEY) {
    try {
        localStorage.setItem(chave, JSON.stringify(cache));
    } catch (error) {
        console.warn('Não foi possível salvar o cache das planilhas.', error);
    }
}

function validarCsvPlanilha(csvText, planilha) {
    const texto = String(csvText || '').replace(/^\uFEFF/, '').trim();
    if (!texto) throw new Error(`Planilha ${planilha.time} retornou conteúdo vazio.`);

    if (/^(?:<!doctype\s+html|<html|<head|<body)/i.test(texto)) {
        throw new Error(`Planilha ${planilha.time} retornou HTML em vez de CSV.`);
    }

    const separador = detectCsvSeparator(texto);
    const linhas = parseCSVCompleto(texto, separador);
    const cabecalho = linhas[0] || [];
    const possuiDados = linhas.slice(1).some(linha => linha.some(valor => String(valor || '').trim()));

    // Os painéis usam colunas até o índice 9 (décima coluna) dessas planilhas.
    if (cabecalho.length < 10) {
        throw new Error(`CSV da equipe ${planilha.time} possui menos de 10 colunas.`);
    }
    if (!possuiDados) {
        throw new Error(`CSV da equipe ${planilha.time} não contém linhas de dados.`);
    }

    return texto;
}

async function fetchComRetry(url) {
    let ultimoErro;
    for (let tentativa = 1; tentativa <= TENTATIVAS_FETCH; tentativa += 1) {
        const controlador = new AbortController();
        const timeout = setTimeout(() => controlador.abort(), TIMEOUT_FETCH_MS);
        try {
            const resposta = await fetch(url, {
                signal: controlador.signal,
                cache: 'default'
            });
            if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
            return await resposta.text();
        } catch (error) {
            ultimoErro = error;
            if (tentativa < TENTATIVAS_FETCH) {
                await new Promise(resolve => setTimeout(resolve, tentativa * 1000));
            }
        } finally {
            clearTimeout(timeout);
        }
    }
    throw ultimoErro || new Error('Falha ao buscar planilha.');
}

export function carregarPlanilhasCache() {
    const cache = lerCache();
    return PLANILHAS.map(planilha => {
        const texto = cache[planilha.id];
        if (!texto) return { ...planilha, texto: '', origem: 'erro' };
        try {
            return { ...planilha, texto: validarCsvPlanilha(texto, planilha), origem: 'cache' };
        } catch (error) {
            console.warn(\`Cache inválido para \${planilha.time}; será atualizado pela internet.\`, error);
            return { ...planilha, texto: '', origem: 'erro' };
        }
    });
}

let atualizacaoPlanilhasEmAndamento = null;

export function carregarPlanilhas(onAtualizacao = null) {
    if (atualizacaoPlanilhasEmAndamento) return atualizacaoPlanilhasEmAndamento;
    atualizacaoPlanilhasEmAndamento = (async () => {
        const cache = lerCache();
        const resultados = await Promise.all(PLANILHAS.map(async planilha => {
            let resultado;
            try {
                const texto = validarCsvPlanilha(await fetchComRetry(planilha.url), planilha);
                resultado = { ...planilha, texto, origem: 'online' };
            } catch (error) {
                const textoEmCache = cache[planilha.id];
                if (textoEmCache) {
                    try {
                        resultado = { ...planilha, texto: validarCsvPlanilha(textoEmCache, planilha), origem: 'cache' };
                        console.warn(\`Planilha \${planilha.id} indisponível; mantendo cache local validado.\`, error);
                    } catch (erroCache) {
                        console.warn(\`Cache da planilha \${planilha.id} também está inválido.\`, erroCache);
                    }
                }
                if (!resultado) resultado = { ...planilha, texto: '', origem: 'erro', erro: error };
            }
            if (resultado.texto && resultado.origem === 'online') cache[planilha.id] = resultado.texto;
            try { onAtualizacao?.(resultado); }
            catch (error) { console.warn('Falha ao aplicar atualização parcial da planilha.', error); }
            return resultado;
        }));
        salvarCache(cache);
        if (!resultados.some(item => item.texto)) throw new Error('Nenhuma planilha disponível.');
        return resultados;
    })().finally(() => { atualizacaoPlanilhasEmAndamento = null; });
    return atualizacaoPlanilhasEmAndamento;
}

function converterSnapshotDocumentacoes(snapshot) {
    return {
        documentacoes: (snapshot.top3_corretores || []).map(item => ({
            nome: item.nome, equipe: item.equipe || '', quantidade: Number(item.quantidade) || 0,
            aprovacoesTotal: 0, aprovacoesComCondicao: 0, foto: ''
        })),
        vendasPorTime: {
            ESPARTA: Number(snapshot.total_por_equipe?.ESPARTA) || 0,
            PERSA: Number(snapshot.total_por_equipe?.PERSAS) || 0,
            CELTA: Number(snapshot.total_por_equipe?.CELTA) || 0,
            ULTRAS: Number(snapshot.total_por_equipe?.ULTRAS) || 0
        },
        mesReferencia: snapshot.mes_referencia || '',
        totalDocumentacoesValidas: Number(snapshot.total_documentacoes_validas) || 0
    };
}

export function carregarDocumentacoesCache() {
    const snapshot = lerCache(CACHE_DOCUMENTACOES_KEY).snapshot;
    return snapshot ? converterSnapshotDocumentacoes(snapshot) : null;
}

let atualizacaoDocumentacoesEmAndamento = null;

export function carregarDocumentacoes() {
    if (atualizacaoDocumentacoesEmAndamento) return atualizacaoDocumentacoesEmAndamento;
    atualizacaoDocumentacoesEmAndamento = (async () => {
        const cache = lerCache(CACHE_DOCUMENTACOES_KEY);
        try {
            const dados = JSON.parse(await fetchComRetry(RANKING_PUBLICO_URL));
            if (dados?.sucesso !== true || typeof dados?.mes_referencia !== 'string' ||
                !dados?.total_por_equipe || !Array.isArray(dados?.top3_corretores)) {
                throw new Error('O endpoint retornou dados de documentações em formato inválido.');
            }
            const snapshot = {
                mes_referencia: dados.mes_referencia,
                total_documentacoes_validas: Number(dados.total_documentacoes_validas) || 0,
                total_por_equipe: {
                    ESPARTA: Number(dados.total_por_equipe.ESPARTA) || 0,
                    CELTA: Number(dados.total_por_equipe.CELTA) || 0,
                    ULTRAS: Number(dados.total_por_equipe.ULTRAS) || 0,
                    PERSAS: Number(dados.total_por_equipe.PERSAS) || 0
                },
                top3_corretores: dados.top3_corretores.slice(0, 3).map(item => ({
                    nome: String(item.nome || ''), quantidade: Number(item.quantidade) || 0, equipe: item.equipe || ''
                }))
            };
            salvarCache({ snapshot }, CACHE_DOCUMENTACOES_KEY);
            return converterSnapshotDocumentacoes(snapshot);
        } catch (error) {
            if (cache.snapshot) {
                console.warn('Endpoint de documentações indisponível; mantendo último resultado salvo.', error);
                return converterSnapshotDocumentacoes(cache.snapshot);
            }
            console.warn('Não foi possível carregar o ranking de documentações pelo Supabase.', error);
            return { documentacoes: [], vendasPorTime: {}, mesReferencia: '', totalDocumentacoesValidas: 0 };
        }
    })().finally(() => { atualizacaoDocumentacoesEmAndamento = null; });
    return atualizacaoDocumentacoesEmAndamento;
}

export function normalizarDados(planilhas) {
    const textos = planilhas.map(item => item.texto || '');
    const resultados = textos.map(csvToArrays);
    const vgv = textos.map((texto, indice) => extrairValorDaSegundaLinha(texto, resultados[indice].separador, 3));
    const cef = textos.map((texto, indice) => extrairValorDaSegundaLinha(texto, resultados[indice].separador, 6));
    const corretores = planilhas.flatMap(item => csvToCorretoresTodos(item.texto, item.time));
    const vendas = planilhas.flatMap(item => csvToSalesRanking(item.texto, item.time).itens);
    return { vgv, cef, corretores, vendas, planilhas };
}
