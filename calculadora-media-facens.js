(() => {
  const PESOS_PADRAO = { ac1: 0.15, ac2: 0.30, ag: 0.10, af: 0.45 };
  const IDS = Object.keys(PESOS_PADRAO);
  const ROTULOS = { ac1: "AC1", ac2: "AC2", ag: "AG", af: "AF" };

  const MIN_MATERIAS = 1;
  const MAX_MATERIAS = 12;
  const MATERIAS_INICIAIS = 6;

  const CHAVE = "calc-media-facens-v3";
  const CHAVE_ANTIGA = "calc-media-facens-v2";

  const $ = (id) => document.getElementById(id);
  const raiz = document.documentElement;

  const formatar = (n) => n.toFixed(2).replace(".", ",");
  const formatar1 = (n) => n.toFixed(1).replace(".", ",");
  const formatarPorcentagem = (peso) =>
    String(Math.round(peso * 10000) / 100).replace(".", ",");

  const escaparHTML = (texto) =>
    String(texto).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);

  function interpretarNota(valor) {
    const texto = String(valor ?? "").trim().replace(",", ".");
    if (texto === "") return null;
    const numero = Number(texto);
    return Number.isFinite(numero) && numero >= 0 && numero <= 10 ? numero : NaN;
  }

  let proximoId = 1;
  const novaMateria = (dados = {}) => ({
    id: proximoId++,
    name: dados.name ?? "",
    ac1: dados.ac1 ?? "",
    ac2: dados.ac2 ?? "",
    ag: dados.ag ?? "",
    af: dados.af ?? "",
    as: dados.as ?? "",
    asAlvo: IDS.includes(dados.asAlvo) ? dados.asAlvo : "auto",
    faltas: dados.faltas ?? "",
    limite: dados.limite ?? "",
    sim: null,
  });

  const LIMITE_FALTAS_PADRAO = 20;

  const pesosValidos = (p) =>
    p &&
    IDS.every((id) => Number.isFinite(p[id]) && p[id] >= 0 && p[id] <= 1) &&
    Math.abs(IDS.reduce((t, id) => t + p[id], 0) - 1) < 1e-6;

  const estado = {
    materias: [],
    meta: "5,0",
    pesos: { ...PESOS_PADRAO },
  };

  function aplicarDados(dados) {
    const lista = Array.isArray(dados?.subjects) ? dados.subjects : [];
    estado.materias = lista
      .slice(0, MAX_MATERIAS)
      .map((m) => novaMateria(m));

    if (estado.materias.length < MIN_MATERIAS) {
      estado.materias = Array.from({ length: MATERIAS_INICIAIS }, () => novaMateria());
    }

    estado.meta = typeof dados?.meta === "string" ? dados.meta : "5,0";
    estado.pesos = pesosValidos(dados?.pesos) ? { ...dados.pesos } : { ...PESOS_PADRAO };
  }

  function carregarSalvo() {
    try {
      const atual = localStorage.getItem(CHAVE);
      if (atual) {
        const dados = JSON.parse(atual);
        if (dados && !dados.versao && dados.meta === "6,0") dados.meta = "5,0";
        return dados;
      }

      const antigo = localStorage.getItem(CHAVE_ANTIGA);
      return antigo ? JSON.parse(antigo) : null;
    } catch {
      return null;
    }
  }

  function exportarDados() {
    return {
      subjects: estado.materias.map(({ name, ac1, ac2, ag, af, as, asAlvo, faltas, limite }) =>
        ({ name, ac1, ac2, ag, af, as, asAlvo, faltas, limite })),
      meta: estado.meta,
      pesos: estado.pesos,
      versao: 2,
    };
  }

  function salvar() {
    try {
      localStorage.setItem(CHAVE, JSON.stringify(exportarDados()));
    } catch {
    }
  }

  const nomeDe = (materia, indice) => materia.name.trim() || `Matéria ${indice + 1}`;

  function lerMeta() {
    const meta = interpretarNota(estado.meta);
    return { meta: meta === null || Number.isNaN(meta) ? 5 : meta, invalida: meta === null || Number.isNaN(meta) };
  }

  function avaliarAS(materia, notas, media, meta) {
    const P = estado.pesos;
    const nota = interpretarNota(materia.as);
    const alvos = (materia.asAlvo === "auto" ? IDS : [materia.asAlvo]).filter((id) => P[id] > 0);

    const opcoes = alvos.map((id) => {
      const semEla = media - notas[id] * P[id];
      return { id, precisa: Math.max(0, (meta - semEla) / P[id]), maximo: semEla + 10 * P[id] };
    });

    const melhor = opcoes
      .filter((o) => o.precisa <= 10 + 1e-9)
      .sort((a, b) => a.precisa - b.precisa)[0];

    const resultado = {
      nota: Number.isNaN(nota) ? null : nota,
      invalida: Number.isNaN(nota),
      necessaria: melhor ? Math.ceil(melhor.precisa * 100) / 100 : null,
      alvoNecessaria: melhor?.id ?? null,
      maximo: Math.max(media, ...opcoes.map((o) => o.maximo)),
      final: media,
      usada: null,
    };

    if (resultado.nota !== null) {
      alvos.forEach((id) => {
        const final = media + Math.max(0, resultado.nota - notas[id]) * P[id];
        if (final > resultado.final + 1e-9) {
          resultado.final = final;
          resultado.usada = id;
        }
      });
    }

    return resultado;
  }

  function avaliar(materia, meta) {
    const P = estado.pesos;
    const notas = {};
    const invalidas = [];

    IDS.forEach((id) => {
      const n = interpretarNota(materia[id]);
      if (Number.isNaN(n)) {
        invalidas.push(id);
        notas[id] = null;
      } else {
        notas[id] = n;
      }
    });

    const media = IDS.reduce((t, id) => t + (notas[id] ?? 0) * P[id], 0);
    const preenchidas = IDS.filter((id) => notas[id] !== null).length;
    const r = { notas, invalidas, media, preenchidas, estado: "", grupo: "vazia", texto: "Preencha as notas", aviso: "", sim: null };

    if (invalidas.length) {
      return { ...r, estado: "bad", grupo: "andamento", texto: "Use notas de 0 a 10" };
    }

    if (preenchidas === IDS.length) {
      const aprovado = media >= meta - 1e-9;
      const as = avaliarAS(materia, notas, media, meta);
      const base = { ...r, completa: true, as, aprovadoSemAS: aprovado };

      if (aprovado) {
        return { ...base, estado: "ok", grupo: "ok", texto: "Aprovado por nota" };
      }

      if (as.invalida) {
        return { ...base, estado: "bad", grupo: "bad", texto: "AS: use nota de 0 a 10" };
      }

      if (as.nota !== null) {
        const passou = as.final >= meta - 1e-9;
        return {
          ...base,
          media: as.final,
          estado: passou ? "ok" : "bad",
          grupo: passou ? "ok" : "bad",
          texto: passou ? "Aprovado com AS" : "Reprovado após AS",
        };
      }

      if (as.necessaria === null) {
        return {
          ...base,
          estado: "bad",
          grupo: "bad",
          texto: "Nem com AS",
          aviso: `Máximo com AS: ${formatar(as.maximo)}`,
        };
      }

      return {
        ...base,
        estado: "bad",
        grupo: "bad",
        texto: "Faça a AS",
        precisa: as.necessaria,
        aviso: `Precisa de ${formatar(as.necessaria)} na AS`,
      };
    }

    if (!preenchidas) return r;

    const faltam = IDS.filter((id) => notas[id] === null && P[id] > 0);
    const pesoFalta = faltam.reduce((t, id) => t + P[id], 0);
    const cenarios = { pior: media, melhor: media + 10 * pesoFalta };
    const necessaria = pesoFalta > 0 ? Math.max(0, (meta - media) / pesoFalta) : (media >= meta - 1e-9 ? 0 : Infinity);
    const soAF = faltam.length === 1 && faltam[0] === "af";
    const base = { ...r, cenarios, precisa: necessaria, sim: soAF ? { necessaria } : null };

    if (necessaria > 10) {
      return { ...base, estado: "bad", grupo: "bad", texto: "Meta fora de alcance", aviso: `Máximo: ${formatar(cenarios.melhor)}` };
    }
    if (necessaria === 0) {
      return { ...base, estado: "ok", grupo: "ok", texto: "Meta já garantida" };
    }

    const precisa = formatar(Math.ceil(necessaria * 100) / 100);
    if (soAF) {
      return { ...base, estado: "warn", grupo: "warn", texto: "Falta a AF", aviso: `Precisa de ${precisa} na AF` };
    }

    const nomes = faltam.map((id) => ROTULOS[id]);
    const quais = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
    return {
      ...base,
      grupo: "andamento",
      texto: "Em andamento",
      aviso: `Média ${precisa} em ${quais}`,
    };
  }

  function avaliarFaltas(materia) {
    const textoFaltas = String(materia.faltas).trim();
    const textoLimite = String(materia.limite ?? "").trim();
    const faltas = Number(textoFaltas);
    const limite = textoLimite === "" ? LIMITE_FALTAS_PADRAO : Number(textoLimite);
    const limiteOk = Number.isInteger(limite) && limite >= 0;
    const faltasOk = textoFaltas === "" || (Number.isInteger(faltas) && faltas >= 0);
    if (!limiteOk || !faltasOk) return { invalidaLimite: !limiteOk, invalidaFaltas: !faltasOk };
    if (textoFaltas === "") return {};
    return { faltas, limite, restam: limite - faltas, estourou: faltas > limite };
  }

  function avaliarMateria(materia, meta) {
    const r = avaliar(materia, meta);
    const f = avaliarFaltas(materia);
    if (f.estourou) {
      return { ...r, faltas: f, estado: "bad", grupo: "bad", texto: "Reprovado por falta", aviso: `${f.faltas} faltas · limite ${f.limite}`, sim: null };
    }
    return { ...r, faltas: f };
  }

  const chaveNome = (t) => String(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
  const mesmaMateria = (a, b) => chaveNome(a) === chaveNome(b);
  const nomeRepetido = (nome, materia) =>
    chaveNome(nome) !== "" && estado.materias.some((m) => m !== materia && mesmaMateria(m.name, nome));

  const lista = $("subjects");
  const celular = matchMedia("(max-width: 640px)");
  const abertos = new Set();

  function alternarCard(card, abrir = !card.classList.contains("aberto")) {
    const id = Number(card.dataset.id);
    if (abrir) abertos.add(id); else abertos.delete(id);
    card.classList.toggle("aberto", abrir);
    card.querySelector(".expandir").setAttribute("aria-expanded", String(abrir));
  }

  const iconeX = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`;

  function htmlCard(materia, indice) {
    const id = materia.id;
    return `
      <article class="card${abertos.has(id) ? " aberto" : ""}" data-id="${id}" aria-label="${escaparHTML(nomeDe(materia, indice))}">
        <div class="head">
          <button type="button" class="icon-btn alca" data-action="alca" aria-label="Mover matéria (arraste, ou use as setas)" title="Arraste para mover">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>
          </button>
          <input
            class="name"
            type="text"
            maxlength="50"
            data-field="name"
            aria-label="Nome da matéria ${indice + 1}"
            placeholder="Matéria ${indice + 1}"
            value="${escaparHTML(materia.name)}"
          >
          <button type="button" class="avg" data-action="conta" aria-label="Ver como a média foi calculada" title="Ver a conta"><span data-out="avg">0,00</span><small>/10</small></button>
          <button type="button" class="icon-btn duplicar" data-action="duplicar" aria-label="Duplicar matéria" title="Duplicar matéria">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
          </button>
          <button type="button" class="icon-btn remove" data-action="remove" aria-label="Remover matéria" title="Remover matéria">${iconeX}</button>
          <button type="button" class="icon-btn expandir" data-action="expandir" aria-expanded="${abertos.has(id)}" aria-label="Abrir ou fechar as notas">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
          </button>
        </div>

        <div class="bar" aria-hidden="true">
          <b data-out="ghost"></b><span data-out="bar"></span><i></i>
        </div>

        <div class="grades">
          ${IDS.map((campo) => `
            <div class="grade">
              <label for="${campo}-${id}">
                ${ROTULOS[campo]}
                <small data-peso="${campo}">${formatarPorcentagem(estado.pesos[campo])}%</small>
              </label>
              <input
                type="text"
                inputmode="decimal"
                id="${campo}-${id}"
                data-field="${campo}"
                placeholder="—"
                autocomplete="off"
                value="${escaparHTML(materia[campo])}"
              >
            </div>
          `).join("")}
        </div>

        <div class="composicao" data-out="composicao" hidden>
          ${IDS.map((campo) => `
            <div class="composicao-item" data-seg="${campo}">
              <span class="composicao-trilho" aria-hidden="true"><i></i></span>
              <small></small>
            </div>`).join("")}
        </div>

        <p class="cenarios" data-out="cenarios" hidden></p>

        <div class="faltas">
          <label for="faltas-${id}">Faltas</label>
          <span class="faltas-passo">
            <button type="button" class="passo" data-action="falta-menos" aria-label="Uma falta a menos">−</button>
            <input type="text" inputmode="numeric" id="faltas-${id}" data-field="faltas" placeholder="0" autocomplete="off" value="${escaparHTML(materia.faltas)}">
            <button type="button" class="passo" data-action="falta-mais" aria-label="Mais uma falta">+</button>
          </span>
          <span aria-hidden="true">de</span>
          <input type="text" inputmode="numeric" data-field="limite" placeholder="${LIMITE_FALTAS_PADRAO}" aria-label="Máximo de faltas da matéria" title="Máximo de faltas (padrão ${LIMITE_FALTAS_PADRAO})" autocomplete="off" value="${escaparHTML(materia.limite)}">
          <span aria-hidden="true">máx.</span>
          <span class="faltas-info" data-out="faltas"></span>
        </div>

        <div class="sim" data-out="sim" hidden>
          <div class="sim-head">
            <label for="sim-${id}">Simular AF</label>
            <input type="text" inputmode="decimal" class="sim-valor" data-out="sim-valor" data-field="simtexto" aria-label="Nota da AF para simular" autocomplete="off" value="0,00">
          </div>
          <input type="range" id="sim-${id}" data-field="sim" min="0" max="10" step="0.01" value="0">
          <p class="sim-result" data-out="sim-result"></p>
        </div>

        <div class="as-box" data-out="as" hidden>
          <div class="as-head">
            <label class="as-titulo" for="as-${id}">Substitutiva <small>AS</small></label>
          </div>
          <div class="as-alvo" role="radiogroup" aria-label="Nota que a AS substitui">
            <span class="as-alvo-rotulo" aria-hidden="true">Substitui</span>
            <div class="as-alvo-opcoes">
              ${["auto", ...IDS].map((campo) => `
                <label title="${campo === "auto" ? "A nota que mais ajuda a passar" : `No lugar da ${ROTULOS[campo]}`}">
                  <input type="radio" name="as-alvo-${id}" value="${campo}" data-field="asAlvo" ${materia.asAlvo === campo ? "checked" : ""}>
                  <span>${campo === "auto" ? "Melhor" : ROTULOS[campo]}</span>
                </label>`).join("")}
            </div>
          </div>
          <div class="as-row">
            <input
              type="text"
              inputmode="decimal"
              id="as-${id}"
              data-field="as"
              placeholder="—"
              autocomplete="off"
              value="${escaparHTML(materia.as)}"
            >
            <p class="as-result" data-out="as-result"></p>
          </div>
        </div>

        <button type="button" class="card-agenda" data-out="agenda" data-action="agenda" hidden></button>

        <div class="cardfoot">
          <span class="status" data-out="status">Preencha as notas</span>
          <span class="note" data-out="aviso"></span>
        </div>

        <div class="faltas-rapido">
          <span data-out="faltas-curto"></span>
          <button type="button" data-action="falta-mais">+1 falta</button>
        </div>

        <span class="swipe-dica" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>Remover</span>

        <div class="card-acoes">
          <button type="button" data-action="duplicar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>
            Duplicar
          </button>
          <button type="button" class="remove" data-action="remove">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>
            Remover
          </button>
        </div>
      </article>
    `;
  }

  function htmlAdicionar() {
    const cheio = estado.materias.length >= MAX_MATERIAS;
    return `
      <div class="add-area">
        <button type="button" class="add-card" data-action="add" ${cheio ? "hidden" : ""}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          Adicionar matéria
          <small>${estado.materias.length} de ${MAX_MATERIAS}</small>
        </button>
        <button type="button" class="add-grade" data-action="grade">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7M8 11h5"/></svg>
          Escolher da grade do curso
        </button>
      </div>
    `;
  }

  let primeiraVez = true;

  function renderizar() {
    if (primeiraVez) {
      primeiraVez = false;
      const vazia = (m) => ![...IDS, "as"].some((id) => String(m[id]).trim() !== "");
      if (estado.materias.every(vazia) && estado.materias[0]) abertos.add(estado.materias[0].id);
    }
    lista.innerHTML = estado.materias.map(htmlCard).join("") + htmlAdicionar();
    atualizar();
  }

  const cardDe = (materia) => lista.querySelector(`.card[data-id="${materia.id}"]`);
  const materiaDe = (el) => {
    const card = el.closest(".card");
    return card ? estado.materias.find((m) => m.id === Number(card.dataset.id)) : null;
  };

  function atualizar() {
    const { meta, invalida } = lerMeta();
    $("meta").classList.toggle("invalid", invalida);
    raiz.style.setProperty("--meta", `${meta * 10}%`);

    const resultados = estado.materias.map((materia, indice) => {
      const r = avaliarMateria(materia, meta);
      const card = cardDe(materia);
      if (!card) return r;

      const out = (nome) => card.querySelector(`[data-out="${nome}"]`);

      const antes = estadosAnteriores.get(materia.id);
      if (animarAprovacao && antes !== undefined && antes !== "ok" && r.estado === "ok") comemorar(card);
      estadosAnteriores.set(materia.id, r.estado);

      card.dataset.state = r.estado;
      card.dataset.grupo = r.grupo;

      atualizarComposicao(card, r);

      const cen = out("cenarios");
      cen.hidden = !r.cenarios || r.grupo === "ok";
      if (!cen.hidden) {
        cen.innerHTML =
          `Zerando o que falta: <strong>${formatar(r.cenarios.pior)}</strong> · Com 10 em tudo: <strong>${formatar(r.cenarios.melhor)}</strong>`;
      }

      const f = r.faltas;
      card.querySelector('[data-field="faltas"]').classList.toggle("invalid", Boolean(f.invalidaFaltas));
      card.querySelector('[data-field="limite"]').classList.toggle("invalid", Boolean(f.invalidaLimite));
      const info = out("faltas");
      info.dataset.nivel = f.limite === undefined ? "" : f.estourou ? "bad" : f.restam <= Math.max(1, Math.floor(f.limite / 4)) ? "warn" : "ok";
      info.textContent = f.limite === undefined
        ? ""
        : f.estourou
          ? `passou ${f.faltas - f.limite} do limite`
          : f.restam === 0
            ? "no limite, nenhuma a mais"
            : `pode faltar mais ${f.restam}`;
      const limiteTexto = String(materia.limite ?? "").trim();
      const curto = out("faltas-curto");
      curto.textContent = `${Number.parseInt(materia.faltas, 10) || 0} de ${limiteTexto === "" ? LIMITE_FALTAS_PADRAO : limiteTexto} faltas`;
      curto.dataset.nivel = info.dataset.nivel;
      card.setAttribute("aria-label", nomeDe(materia, indice));
      out("avg").textContent = formatar(r.media);
      out("bar").style.width = `${r.media * 10}%`;
      out("status").textContent = r.texto;
      out("aviso").textContent = r.aviso;

      IDS.forEach((campo) => {
        card.querySelector(`[data-field="${campo}"]`).classList.toggle("invalid", r.invalidas.includes(campo));
      });

      const campoNome = card.querySelector('[data-field="name"]');
      const repetido = nomeRepetido(materia.name, materia);
      campoNome.classList.toggle("invalid", repetido);
      campoNome.title = repetido ? "Já existe outra matéria com esse nome" : "";

      card.querySelectorAll(".remove").forEach((b) => { b.disabled = estado.materias.length <= MIN_MATERIAS; });

      const sim = out("sim");
      if (r.sim) {
        if (materia.sim === null) {
          materia.sim = Math.min(10, Math.ceil(r.sim.necessaria * 100 - 1e-9) / 100);
        }
        const valor = materia.sim;
        const final = r.media + valor * estado.pesos.af;
        const passa = final >= meta - 1e-9;

        sim.hidden = false;
        sim.dataset.passa = passa ? "sim" : "nao";
        const range = card.querySelector('[data-field="sim"]');
        range.value = valor;
        range.style.setProperty("--pos", `${valor * 10}%`);
        const campoSim = out("sim-valor");
        if (document.activeElement !== campoSim) {
          campoSim.value = formatar(valor);
          campoSim.classList.remove("invalid");
        }
        out("sim-result").innerHTML =
          `Média final <strong>${formatar(final)}</strong> · ${passa ? "aprovado ✓" : "abaixo da média"}`;
        out("ghost").style.width = `${final * 10}%`;
        r.simFinal = final;
      } else {
        materia.sim = null;
        sim.hidden = true;
        out("ghost").style.width = "0";
      }

      const caixaAS = out("as");
      const temAS = String(materia.as).trim() !== "";
      const mostrarAS = Boolean(r.as) && (!r.aprovadoSemAS || temAS);
      caixaAS.hidden = !mostrarAS;

      if (mostrarAS) {
        const a = r.as;
        card.querySelectorAll('[data-field="asAlvo"]').forEach((r) => { r.checked = r.value === materia.asAlvo; });
        card.querySelector('[data-field="as"]').classList.toggle("invalid", a.invalida);
        caixaAS.dataset.passa = r.texto === "Aprovado com AS" ? "sim" : "nao";

        let texto;
        if (r.aprovadoSemAS) {
          texto = "Você já passou sem a AS.";
        } else if (a.invalida) {
          texto = "Use uma nota de 0 a 10.";
        } else if (a.nota !== null) {
          texto = a.usada
            ? `Média com AS <strong>${formatar(a.final)}</strong> · no lugar da ${ROTULOS[a.usada]}`
            : "A AS não supera a nota substituída.";
        } else if (a.necessaria !== null) {
          texto = `Tire <strong>${formatar(a.necessaria)}</strong> para passar · no lugar da ${ROTULOS[a.alvoNecessaria]}`;
        } else {
          texto = `Mesmo com 10, a média chega a <strong>${formatar(a.maximo)}</strong>.`;
        }
        out("as-result").innerHTML = texto;
      }

      return r;
    });

    atualizarResumo(resultados);
    atualizarAgendaNosCards();
    ultimosResultados = resultados;

    if (!lista.contains(document.activeElement)) organizar();
    return resultados;
  }

  function atualizarComposicao(card, r) {
    const P = estado.pesos;
    const caixa = card.querySelector('[data-out="composicao"]');
    const algumaNota = IDS.some((id) => r.notas[id] !== null);
    caixa.hidden = !algumaNota || r.invalidas.length > 0;
    if (caixa.hidden) return;

    const usadaAS = r.as?.usada && r.as.nota !== null ? r.as.usada : null;
    const partes = [];
    IDS.forEach((id) => {
      const item = caixa.querySelector(`[data-seg="${id}"]`);
      const maximo = 10 * P[id];
      item.classList.toggle("sem-peso", P[id] <= 0);
      if (P[id] <= 0) return;

      const nota = id === usadaAS ? r.as.nota : r.notas[id];
      const vazio = nota === null;
      item.classList.toggle("vazio", vazio);
      item.querySelector("i").style.width = `${vazio ? 0 : nota * 10}%`;
      item.querySelector("small").textContent = vazio
        ? `até ${formatar(maximo)}`
        : `+${formatar(nota * P[id])}${id === usadaAS ? " AS" : ""}`;
      item.title = vazio
        ? `${ROTULOS[id]}: ainda sem nota, vale até ${formatar(maximo)} pontos`
        : `${ROTULOS[id]}: ${formatar(nota * P[id])} de ${formatar(maximo)} pontos`;
      partes.push(item.title);
    });
    caixa.setAttribute("role", "group");
    caixa.setAttribute("aria-label", `Pontos na média: ${partes.join("; ")}`);
  }


  const estadosAnteriores = new Map();
  let animarAprovacao = false;
  let ultimosResultados = [];

  const CHAVE_PREFS = "calc-media-facens-prefs";
  const prefs = (() => {
    try {
      return { ordem: "minha", foco: false, ...JSON.parse(localStorage.getItem(CHAVE_PREFS) || "{}") };
    } catch {
      return { ordem: "minha", foco: false };
    }
  })();
  const salvarPrefs = () => {
    try { localStorage.setItem(CHAVE_PREFS, JSON.stringify(prefs)); } catch {}
  };

  const PESO_GRUPO = { bad: 0, warn: 1, andamento: 2, vazia: 3, ok: 4 };

  function organizar() {
    const cards = estado.materias.map((m, i) => ({ m, r: ultimosResultados[i], card: cardDe(m), i }));
    const ordenados = [...cards].sort((a, b) =>
      (PESO_GRUPO[a.r?.grupo] ?? 3) - (PESO_GRUPO[b.r?.grupo] ?? 3) ||
      (b.r?.precisa ?? 0) - (a.r?.precisa ?? 0) ||
      a.i - b.i);

    ordenados.forEach(({ card }, posicao) => {
      if (card) card.style.order = prefs.ordem === "prioridade" ? String(posicao) : "";
    });

    let visiveis = 0;
    cards.forEach(({ card, r }) => {
      if (!card) return;
      const esconder = prefs.foco && r?.grupo === "ok";
      card.hidden = esconder;
      if (!esconder) visiveis++;
    });
    $("foco-vazio").hidden = !(prefs.foco && visiveis === 0);

    document.querySelectorAll("[data-ordem]").forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.ordem === prefs.ordem)));
    $("foco").setAttribute("aria-pressed", String(prefs.foco));
  }

  document.querySelectorAll("[data-ordem]").forEach((b) => b.addEventListener("click", () => {
    prefs.ordem = b.dataset.ordem;
    salvarPrefs();
    organizar();
  }));

  $("foco").addEventListener("click", () => {
    prefs.foco = !prefs.foco;
    salvarPrefs();
    organizar();
  });

  lista.addEventListener("focusout", (e) => {
    if (e.target.dataset?.field === "name") {
      const materia = materiaDe(e.target);
      if (materia && nomeRepetido(materia.name, materia)) {
        const digitado = materia.name.trim();
        materia.name = nomeRepetido(nomeAntes, materia) ? "" : nomeAntes;
        e.target.value = materia.name;
        salvar();
        atualizar();
        mostrarAviso(`Já existe a matéria "${digitado}". Use outro nome.`);
      }
    }
    if (e.target.dataset?.field === "simtexto") {
      const materia = materiaDe(e.target);
      if (materia?.sim != null) {
        e.target.value = formatar(materia.sim);
        e.target.classList.remove("invalid");
      }
    }
    setTimeout(() => { if (!lista.contains(document.activeElement)) organizar(); }, 0);
  });

  const CORES_CONFETE = ["#22a45d", "#0057a3", "#00a9d6", "#e0961a", "#7ee8a5"];

  function comemorar(card) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    navigator.vibrate?.(18);
    const camada = document.createElement("div");
    camada.className = "confete";
    camada.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 18; i++) {
      const p = document.createElement("i");
      const angulo = (Math.PI * 2 * i) / 18 + Math.random() * 0.4;
      const distancia = 60 + Math.random() * 70;
      p.style.setProperty("--x", `${Math.cos(angulo) * distancia}px`);
      p.style.setProperty("--y", `${Math.sin(angulo) * distancia - 30}px`);
      p.style.setProperty("--r", `${Math.round(Math.random() * 540 - 270)}deg`);
      p.style.background = CORES_CONFETE[i % CORES_CONFETE.length];
      camada.append(p);
    }
    card.append(camada);
    setTimeout(() => camada.remove(), 1000);
  }

  const CAMPOS_NOTA = new Set([...IDS, "as"]);

  function camposEmOrdem() {
    return [...lista.querySelectorAll(".card:not([hidden])")]
      .map((card, i) => ({ card, i, ordem: Number(card.style.order || 0) }))
      .sort((a, b) => a.ordem - b.ordem || a.i - b.i)
      .flatMap(({ card }) => [...card.querySelectorAll('input[type="text"]')].filter((el) => el.offsetParent !== null));
  }

  let nomeAntes = "";

  lista.addEventListener("focusin", (e) => {
    if (e.target.dataset?.field === "name") nomeAntes = e.target.value;
    const card = e.target.closest(".card");
    if (card && celular.matches && !card.classList.contains("aberto") && e.target.matches("input")) alternarCard(card, true);
  });

  document.querySelectorAll("[data-tab]").forEach((b) => {
    b.addEventListener("click", () => $(b.dataset.tab).click());
  });

  lista.addEventListener("keydown", (e) => {
    const campo = e.target.dataset?.field;
    if (!campo || e.target.type !== "text") return;

    if (e.key === "Enter") {
      e.preventDefault();
      const campos = camposEmOrdem();
      const proximo = campos[campos.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
      proximo?.focus();
      proximo?.select();
      return;
    }

    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (CAMPOS_NOTA.has(campo) || campo === "faltas" || campo === "limite")) {
      e.preventDefault();
      const ehNota = CAMPOS_NOTA.has(campo);
      const passo = (ehNota ? 0.5 : 1) * (e.key === "ArrowUp" ? 1 : -1);
      const atual = Number(e.target.value.trim().replace(",", ".")) || 0;
      let novo = Math.max(0, atual + passo);
      if (ehNota) novo = Math.min(10, Math.round(novo * 2) / 2);
      e.target.value = ehNota ? (Number.isInteger(novo) ? String(novo) : formatar1(novo)) : String(Math.round(novo));
      e.target.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });

  const ROTULOS_RESUMO = {
    ok: ["aprovada", "aprovadas"],
    warn: ["depende da AF", "dependem da AF"],
    bad: ["em risco", "em risco"],
    andamento: ["em andamento", "em andamento"],
  };

  function atualizarResumo(resultados) {
    const conta = { ok: 0, warn: 0, bad: 0, andamento: 0 };
    resultados.forEach((r) => {
      if (r.grupo in conta) conta[r.grupo]++;
    });

    Object.entries(conta).forEach(([grupo, n]) => {
      const item = document.querySelector(`[data-resumo="${grupo}"]`);
      item.querySelector("b").textContent = n;
      item.querySelector("span").textContent = ROTULOS_RESUMO[grupo][n === 1 ? 0 : 1];
      item.classList.toggle("zero", n === 0);
    });

    const completas = resultados.filter((r) => r.completa);
    const geral = $("media-geral");
    const detalhe = $("media-geral-detalhe");

    if (completas.length) {
      const media = completas.reduce((t, r) => t + r.media, 0) / completas.length;
      geral.hidden = false;
      geral.textContent = formatar(media);
      detalhe.textContent = `${completas.length} de ${resultados.length} ${resultados.length === 1 ? "matéria completa" : "matérias completas"}`;
    } else {
      geral.hidden = true;
      geral.textContent = "";
      detalhe.textContent = "Complete as 4 notas de uma matéria";
    }
  }

  lista.addEventListener("input", (e) => {
    const campo = e.target.dataset.field;
    const materia = materiaDe(e.target);
    if (!campo || !materia) return;

    if (campo === "sim") {
      materia.sim = Number(e.target.value);
    } else if (campo === "simtexto") {
      const n = interpretarNota(e.target.value);
      const ok = n !== null && !Number.isNaN(n);
      e.target.classList.toggle("invalid", !ok && e.target.value.trim() !== "");
      if (!ok) return;
      materia.sim = Math.round(n * 100) / 100;
    } else {
      materia[campo] = e.target.value;
      salvar();
    }
    animarAprovacao = campo !== "sim" && campo !== "simtexto" && campo !== "name";
    atualizar();
    animarAprovacao = false;
  });

  let ignorarClique = false;

  function mudarFalta(materia, passo) {
    if (!materia) return;
    const antes = materia.faltas;
    const novo = Math.max(0, (Number.parseInt(materia.faltas, 10) || 0) + passo);
    materia.faltas = String(novo);
    const campo = cardDe(materia)?.querySelector('[data-field="faltas"]');
    if (campo) campo.value = materia.faltas;
    salvar();
    atualizar();
    if (passo > 0) {
      navigator.vibrate?.(12);
      const f = avaliarFaltas(materia);
      const indice = estado.materias.indexOf(materia);
      mostrarAviso(`Falta em ${nomeDe(materia, indice)} · ${novo} de ${f.limite ?? LIMITE_FALTAS_PADRAO}`, {
        desfazer: () => {
          materia.faltas = antes;
          const c = cardDe(materia)?.querySelector('[data-field="faltas"]');
          if (c) c.value = antes;
          salvar();
          atualizar();
        },
      });
    }
  }

  lista.addEventListener("click", (e) => {
    if (ignorarClique) {
      e.preventDefault();
      return;
    }
    const card = e.target.closest(".card");
    if (card && celular.matches && !e.target.closest('[data-action="alca"], .faltas-rapido button')) {
      if (!card.classList.contains("aberto") || e.target.closest('[data-action="expandir"]')) {
        alternarCard(card);
        if (card.classList.contains("aberto")) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
        return;
      }
    }

    const botao = e.target.closest("[data-action]");
    if (!botao) return;

    if (botao.dataset.action === "add") {
      if (estado.materias.length >= MAX_MATERIAS) return;
      const nova = novaMateria();
      estado.materias.push(nova);
      abertos.add(nova.id);
      salvar();
      renderizar();
      const nome = cardDe(nova).querySelector(".name");
      nome.focus();
      cardDe(nova).scrollIntoView({ block: "nearest", behavior: "smooth" });
      return;
    }

    if (botao.dataset.action === "agenda") {
      const materia = materiaDe(botao);
      abrirAgenda({ materia: materia ? nomeDe(materia, estado.materias.indexOf(materia)) : "" });
      return;
    }

    if (botao.dataset.action === "remove") {
      removerMateria(materiaDe(botao));
      return;
    }

    if (botao.dataset.action === "duplicar") {
      duplicarMateria(materiaDe(botao));
      return;
    }

    if (botao.dataset.action === "falta-mais" || botao.dataset.action === "falta-menos") {
      mudarFalta(materiaDe(botao), botao.dataset.action === "falta-mais" ? 1 : -1);
      return;
    }

    if (botao.dataset.action === "conta") {
      mostrarConta(materiaDe(botao));
      return;
    }

    if (botao.dataset.action === "grade") {
      abrirGrade();
    }
  });

  function duplicarMateria(materia) {
    if (!materia) return;
    if (estado.materias.length >= MAX_MATERIAS) {
      mostrarAviso(`Já tem ${MAX_MATERIAS} matérias, o máximo.`);
      return;
    }
    const indice = estado.materias.indexOf(materia);
    const nome = nomeDe(materia, indice);
    const { name, ac1, ac2, ag, af, as, asAlvo, faltas, limite } = materia;
    let nomeCopia = `${nome} (cópia)`;
    for (let n = 2; nomeRepetido(nomeCopia, null); n++) nomeCopia = `${nome} (cópia ${n})`;
    const copia = novaMateria({ name: nomeCopia.slice(0, 50), ac1, ac2, ag, af, as, asAlvo, faltas, limite });
    estado.materias.splice(indice + 1, 0, copia);
    salvar();
    renderizar();
    const card = cardDe(copia);
    card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    card?.querySelector(".name")?.select();
    mostrarAviso(`"${nome}" duplicada`);
  }

  let deslize = null;

  lista.addEventListener("pointerdown", (e) => {
    if (!celular.matches || e.button > 0) return;
    const card = e.target.closest(".card");
    if (!card || e.target.closest("input, button, select, label, textarea")) return;
    deslize = { card, id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, ativo: false };
  });

  lista.addEventListener("pointermove", (e) => {
    if (!deslize || e.pointerId !== deslize.id) return;
    const dx = e.clientX - deslize.x;
    const dy = e.clientY - deslize.y;
    if (!deslize.ativo) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        deslize = null;
        return;
      }
      if (dx > -12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      deslize.ativo = true;
      deslize.card.classList.add("deslizando");
      try { deslize.card.setPointerCapture(e.pointerId); } catch {}
    }
    deslize.dx = Math.min(0, dx);
    const card = deslize.card;
    card.style.setProperty("--deslize", `${deslize.dx}px`);
    card.classList.toggle("vai-remover", deslize.dx < -card.offsetWidth * 0.35);
  });

  function soltarDeslize(e) {
    if (!deslize || e.pointerId !== deslize.id) return;
    const { card, dx, ativo } = deslize;
    deslize = null;
    if (!ativo) return;
    ignorarClique = true;
    setTimeout(() => { ignorarClique = false; }, 60);
    card.classList.remove("deslizando");
    const remover = e.type === "pointerup" && dx < -card.offsetWidth * 0.35;
    if (remover && estado.materias.length > MIN_MATERIAS) {
      navigator.vibrate?.(15);
      card.style.setProperty("--deslize", "-110%");
      card.classList.add("saindo");
      setTimeout(() => removerMateria(materiaDe(card)), 180);
      return;
    }
    if (remover) mostrarAviso("Precisa ter pelo menos uma matéria.");
    card.style.removeProperty("--deslize");
    card.classList.remove("vai-remover");
  }

  lista.addEventListener("pointerup", soltarDeslize);
  lista.addEventListener("pointercancel", soltarDeslize);

  function aplicarOrdemDoDOM() {
    const ids = [...lista.querySelectorAll(".card")].map((c) => Number(c.dataset.id));
    estado.materias.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    salvar();
  }

  function moverMateria(materia, delta) {
    const i = estado.materias.indexOf(materia);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= estado.materias.length) return;
    estado.materias.splice(i, 1);
    estado.materias.splice(j, 0, materia);
    salvar();
    renderizar();
    cardDe(materia)?.querySelector(".alca")?.focus();
  }

  let arrasto = null;

  lista.addEventListener("pointerdown", (e) => {
    const alca = e.target.closest(".alca");
    if (!alca || e.button > 0) return;
    if (prefs.ordem === "prioridade") {
      mostrarAviso("Para arrastar, volte para \"Minha ordem\".");
      return;
    }
    e.preventDefault();
    const card = alca.closest(".card");
    arrasto = { card, alca, id: e.pointerId };
    card.classList.add("arrastando");
    try { alca.setPointerCapture(e.pointerId); } catch {}
    lista.classList.add("reordenando");
  });

  lista.addEventListener("pointermove", (e) => {
    if (!arrasto || e.pointerId !== arrasto.id) return;
    const { card } = arrasto;
    if (e.clientY < 90) scrollBy(0, -12);
    else if (e.clientY > innerHeight - 120) scrollBy(0, 12);

    card.style.visibility = "hidden";
    const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest(".card");
    card.style.visibility = "";
    if (!alvo || alvo === card || alvo.hidden) return;

    const cards = [...lista.querySelectorAll(".card")];
    const depois = cards.indexOf(alvo) > cards.indexOf(card);
    lista.insertBefore(card, depois ? alvo.nextSibling : alvo);
  });

  function terminarArrasto(e) {
    if (!arrasto || (e && e.pointerId !== arrasto.id)) return;
    arrasto.card.classList.remove("arrastando");
    lista.classList.remove("reordenando");
    arrasto = null;
    aplicarOrdemDoDOM();
    renderizar();
  }

  lista.addEventListener("pointerup", terminarArrasto);
  lista.addEventListener("pointercancel", terminarArrasto);

  lista.addEventListener("keydown", (e) => {
    const alca = e.target.closest?.(".alca");
    if (!alca || (e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
    e.preventDefault();
    if (prefs.ordem === "prioridade") return;
    moverMateria(materiaDe(alca), e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1);
  });

  function diasDaSemana(eventos) {
    const porDia = new Map();
    eventos.forEach((e) => {
      if (!porDia.has(e.data)) porDia.set(e.data, []);
      porDia.get(e.data).push(e);
    });
    const dias = [];
    let uteis = 0;
    for (let d = doISO(hojeISO()); uteis < 5; d = somarDias(d, 1)) {
      const iso = paraISO(d);
      const util = diaUtil(d);
      if (util) uteis++;
      if (util || porDia.has(iso)) dias.push({ d, iso, eventos: porDia.get(iso) || [] });
    }
    return dias;
  }

  function desenharSemana(proximos) {
    const bloco = $("semana");
    if (!agenda.length) {
      bloco.hidden = true;
      return;
    }
    const dias = diasDaSemana(proximos);
    const total = dias.reduce((t, x) => t + x.eventos.length, 0);
    bloco.hidden = false;
    $("semana-resumo").textContent = total
      ? `${total} ${total === 1 ? "avaliação" : "avaliações"} nos próximos 5 dias úteis`
      : "Nada marcado nos próximos 5 dias úteis";

    const hoje = hojeISO();
    const amanha = paraISO(somarDias(doISO(hoje), 1));
    $("semana-dias").innerHTML = dias.map(({ d, iso, eventos }) => {
      const nome = iso === hoje ? "Hoje" : iso === amanha ? "Amanhã" : maiuscula(DIAS_SEMANA[d.getDay()]);
      return `
        <li class="semana-dia${eventos.length ? "" : " livre"}${iso === hoje ? " hoje" : ""}">
          <span class="semana-data"><b>${nome}</b><small>${diaMes(d)}</small></span>
          <span class="semana-eventos">${eventos.length
            ? eventos.map((e) => `<span class="semana-evento" data-urgencia="${urgencia(e.data)}"><span class="ag-tipo" data-tipo="${e.tipo}">${escaparHTML(TIPOS[e.tipo])}</span><span class="semana-materia">${escaparHTML(e.materia || e.descricao || "Sem matéria")}</span></span>`).join("")
            : '<span class="semana-livre">livre</span>'}</span>
        </li>`;
    }).join("");
  }

  $("semana-agenda").addEventListener("click", () => abrirAgenda());

  const porcento = (peso) => `${formatarPorcentagem(peso)}%`;

  function mostrarConta(materia) {
    if (!materia) return;
    const { meta } = lerMeta();
    const P = estado.pesos;
    const r = avaliarMateria(materia, meta);
    const indice = estado.materias.indexOf(materia);
    const usadaAS = r.as?.usada && r.as.nota !== null ? r.as.usada : null;

    $("conta-materia").textContent = nomeDe(materia, indice);

    let soma = 0;
    $("conta-linhas").innerHTML = IDS.filter((id) => P[id] > 0).map((id) => {
      const original = r.notas[id];
      const nota = id === usadaAS ? r.as.nota : original;
      if (nota === null) {
        return `<tr class="falta"><th>${ROTULOS[id]}</th><td>—</td><td>× ${porcento(P[id])}</td><td>falta</td></tr>`;
      }
      const pontos = nota * P[id];
      soma += pontos;
      const rotulo = id === usadaAS
        ? `${ROTULOS[id]} <small>AS no lugar de ${formatar1(original)}</small>`
        : ROTULOS[id];
      return `<tr><th>${rotulo}</th><td>${formatar1(nota)}</td><td>× ${porcento(P[id])}</td><td>${formatar(pontos)}</td></tr>`;
    }).join("");

    $("conta-total").textContent = formatar(soma);

    const faltamIds = IDS.filter((id) => P[id] > 0 && r.notas[id] === null);
    const pesoFalta = faltamIds.reduce((t, id) => t + P[id], 0);
    const faltamPontos = Math.max(0, meta - soma);
    let explica;

    if (r.invalidas.length) {
      explica = "Tem nota fora de 0 a 10. Corrija para ver a conta certinha.";
    } else if (r.faltas?.estourou) {
      explica = `Passou do limite de faltas (${r.faltas.faltas} de ${r.faltas.limite}), então reprova por falta mesmo com nota.`;
    } else if (!faltamIds.length) {
      if (soma >= meta - 1e-9) {
        explica = `${formatar(soma)} é maior ou igual à mínima ${formatar1(meta)}: aprovado.${usadaAS ? " A AS entrou no lugar da nota que mais ajudava." : ""}`;
      } else if (r.as?.necessaria != null) {
        explica = `Ficou ${formatar(faltamPontos)} abaixo da mínima ${formatar1(meta)}. A AS pode entrar no lugar da ${ROTULOS[r.as.alvoNecessaria]}: precisa de ${formatar(r.as.necessaria)} nela.`;
      } else {
        explica = `Ficou ${formatar(faltamPontos)} abaixo da mínima ${formatar1(meta)}, e nem a AS alcança.`;
      }
    } else if (faltamPontos <= 1e-9) {
      explica = `Já tem ${formatar(soma)} pontos, que é a mínima ${formatar1(meta)}: está garantido mesmo zerando o que falta.`;
    } else {
      const nomes = faltamIds.map((id) => ROTULOS[id]).join(" + ");
      const precisa = Math.ceil((faltamPontos / pesoFalta) * 100 - 1e-9) / 100;
      explica = `Faltam ${formatar(faltamPontos)} pontos para ${formatar1(meta)}. ${nomes} ${faltamIds.length === 1 ? "vale" : "valem"} ${porcento(pesoFalta)}, então: ${formatar(faltamPontos)} ÷ ${formatar(pesoFalta)} = ${formatar(precisa)} ${faltamIds.length === 1 ? `na ${nomes}` : "de média nelas"}.`;
    }
    $("conta-explica").textContent = explica;
    $("conta-dialog").showModal();
  }

  $("conta-fechar").addEventListener("click", () => $("conta-dialog").close());

  // ---------- Matérias do curso (grade) ----------

  const CURSOS = {
    "eng-computacao": {
      nome: "Engenharia da Computação",
      semestres: [
        ["Algoritmos e Programação", "Análise de Dados", "Fundamentos de Matemática e Física", "Programação e IoT", "Comunicação Efetiva", "UPX - Engenharia Criativa"],
        ["Cálculo Diferencial e Integral", "Programação Estruturada", "Fundamentos de Química", "Web Design", "Conexão Homem e Sociedade", "UPX - Sustentabilidade e Meio Ambiente"],
        ["Arquitetura e Organização Básica de Computadores", "Fenômenos Elétricos", "Métodos Numéricos", "Modelagem Matemática", "Design Colaborativo", "UPX - Engenharia da Inovação"],
        ["Banco de Dados", "Construção de Ambientes Virtuais", "Métodos Aplicados à Engenharia - Grupo 2", "Programação Orientada a Objetos", "Transformação Digital", "UPX - Smart Cities"],
        ["Desenvolvimento Web", "Estrutura de Dados", "Sistemas Operacionais", "Eletiva", "UPX - Domótica"],
        ["Desenvolvimento Mobile", "Eletrônica Analógica", "Redes de Computadores", "Eletiva", "UPX - Educação, Agro e Saúde 4.0"],
        ["Eletrônica Digital Computacional", "Engenharia de Software", "Processamento de Imagens", "Eletiva", "UPX - TIC para Cidades Inteligentes"],
        ["Arquitetura Orientada a Serviços", "Processamento de Sinais", "Reconhecimento de Padrões", "Eletiva", "UPX - Realidade Aumentada"],
        ["Linguagens Formais e Compiladores", "Inteligência Artificial", "Eletiva - Trilha", "Gestão Empresarial", "Trabalho de Conclusão de Curso I", "Tópicos Especiais em Engenharia da Computação I"],
        ["Programação Distribuída", "Sistemas Digitais", "Eletiva - Trilha", "Gestão do Trabalho", "Trabalho de Conclusão de Curso II", "Tópicos Especiais em Engenharia da Computação II"],
      ],
    },
  };

  const dialogoGrade = $("grade-dialog");
  let gradeCurso = prefs.gradeCurso in CURSOS || prefs.gradeCurso === "outro" ? prefs.gradeCurso : Object.keys(CURSOS)[0];
  let gradeSemestre = Number.isInteger(prefs.gradeSemestre) ? prefs.gradeSemestre : 0;

  function desenharGrade() {
    const outro = gradeCurso === "outro";
    ["grade-semestre-campo", "grade-lista", "grade-dica", "grade-acoes"].forEach((id) => { $(id).hidden = outro; });
    $("grade-outra-rotulo").textContent = outro
      ? "Digite o nome de cada matéria e toque em Criar"
      : "Faltou alguma? Crie pelo nome";
    if (outro) return;
    const curso = CURSOS[gradeCurso];
    gradeSemestre = Math.min(gradeSemestre, curso.semestres.length - 1);
    $("grade-semestres").innerHTML = curso.semestres.map((_, i) =>
      `<button type="button" role="radio" aria-checked="${i === gradeSemestre}" data-semestre="${i}">${i + 1}º</button>`).join("");

    const jaTem = (nome) => estado.materias.some((m) => m.name.trim() && mesmaMateria(m.name, nome));
    $("grade-lista").innerHTML = curso.semestres[gradeSemestre].map((nome, i) => `
      <li>
        <label>
          <input type="checkbox" data-grade-i="${i}" checked>
          <span>${escaparHTML(nome)}</span>
          ${jaTem(nome) ? '<small>já está na lista</small>' : ""}
        </label>
      </li>`).join("");
    atualizarBotoesGrade();
  }

  function selecionadasGrade() {
    if (gradeCurso === "outro") return [];
    const nomes = CURSOS[gradeCurso].semestres[gradeSemestre];
    return [...$("grade-lista").querySelectorAll("input:checked")].map((c) => nomes[Number(c.dataset.gradeI)]);
  }

  function atualizarBotoesGrade() {
    const n = selecionadasGrade().length;
    const temAtuais = estado.materias.some((m) => m.name.trim() || [...IDS, "as"].some((id) => String(m[id]).trim() !== ""));
    $("grade-usar").disabled = n === 0;
    $("grade-juntar").disabled = n === 0;
    $("grade-juntar").hidden = !temAtuais;
    $("grade-usar").textContent = temAtuais ? "Substituir tudo" : `Usar ${n} ${n === 1 ? "matéria" : "matérias"}`;
    $("grade-usar").className = temAtuais ? "" : "primary";
    $("grade-juntar").textContent = `Adicionar ${n} às atuais`;
  }

  function abrirGrade() {
    $("grade-curso").innerHTML = Object.entries(CURSOS)
      .map(([id, c]) => `<option value="${id}"${id === gradeCurso ? " selected" : ""}>${escaparHTML(c.nome)}</option>`).join("")
      + `<option value="outro"${gradeCurso === "outro" ? " selected" : ""}>Outro curso (digitar as matérias)</option>`;
    $("grade-outra").value = "";
    $("grade-outra-msg").textContent = "";
    desenharGrade();
    dialogoGrade.showModal();
  }

  function lembrarGrade() {
    prefs.gradeCurso = gradeCurso;
    prefs.gradeSemestre = gradeSemestre;
    salvarPrefs();
  }

  $("grade-curso").addEventListener("change", (e) => {
    gradeCurso = e.target.value;
    gradeSemestre = 0;
    desenharGrade();
  });

  $("grade-semestres").addEventListener("click", (e) => {
    const b = e.target.closest("[data-semestre]");
    if (!b) return;
    gradeSemestre = Number(b.dataset.semestre);
    desenharGrade();
  });

  $("grade-lista").addEventListener("change", atualizarBotoesGrade);

  $("grade-outra-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const campo = $("grade-outra");
    const nome = campo.value.trim().replace(/\s+/g, " ");
    const msg = $("grade-outra-msg");
    msg.dataset.tipo = "erro";
    if (!nome) {
      msg.textContent = "Digite o nome da matéria.";
      campo.focus();
      return;
    }
    if (estado.materias.some((m) => mesmaMateria(m.name, nome))) {
      msg.textContent = `${nome} já está na lista.`;
      campo.select();
      return;
    }
    const vazia = (m) => !m.name.trim() && ![...IDS, "as"].some((id) => String(m[id]).trim() !== "");
    estado.materias = estado.materias.filter((m) => !vazia(m));
    if (estado.materias.length >= MAX_MATERIAS) {
      msg.textContent = `Já tem ${MAX_MATERIAS} matérias, o máximo.`;
      renderizar();
      return;
    }
    estado.materias.push(novaMateria({ name: nome }));
    if (gradeCurso === "outro") lembrarGrade();
    salvar();
    renderizar();
    if (gradeCurso !== "outro") desenharGrade();
    msg.dataset.tipo = "ok";
    msg.textContent = `✓ ${nome} criada (${estado.materias.length} de ${MAX_MATERIAS})`;
    campo.value = "";
    campo.focus();
  });
  $("grade-fechar").addEventListener("click", () => dialogoGrade.close());

  $("grade-juntar").addEventListener("click", () => {
    const nomes = selecionadasGrade();
    const vazia = (m) => !m.name.trim() && ![...IDS, "as"].some((id) => String(m[id]).trim() !== "");
    estado.materias = estado.materias.filter((m) => !vazia(m));
    let novas = 0;
    let sobraram = 0;
    nomes.forEach((nome) => {
      if (estado.materias.some((m) => mesmaMateria(m.name, nome))) return;
      if (estado.materias.length >= MAX_MATERIAS) {
        sobraram++;
        return;
      }
      estado.materias.push(novaMateria({ name: nome }));
      novas++;
    });
    if (!estado.materias.length) estado.materias = [novaMateria()];
    lembrarGrade();
    salvar();
    renderizar();
    dialogoGrade.close();
    mostrarAviso(sobraram
      ? `${novas} adicionadas; ${sobraram} não couberam (máx. ${MAX_MATERIAS})`
      : novas ? `${novas} ${novas === 1 ? "matéria adicionada" : "matérias adicionadas"}` : "Essas matérias já estavam na lista");
  });

  $("grade-usar").addEventListener("click", async () => {
    const nomes = selecionadasGrade();
    if (!nomes.length) return;
    if (algumaNota()) {
      dialogoGrade.close();
      const ok = await confirmar({
        titulo: "Substituir suas matérias?",
        texto: `As matérias atuais e as notas delas serão trocadas pelas ${nomes.length} do ${gradeSemestre + 1}º semestre.`,
        acao: "Substituir",
        icone: "importar",
      });
      if (!ok) {
        dialogoGrade.showModal();
        return;
      }
    }
    estado.materias = nomes.map((nome) => novaMateria({ name: nome }));
    lembrarGrade();
    salvar();
    renderizar();
    if (dialogoGrade.open) dialogoGrade.close();
    mostrarAviso(`${CURSOS[gradeCurso].nome} · ${gradeSemestre + 1}º semestre`);
    lista.querySelector('[data-field="ac1"]')?.focus();
  });

  let ultimaRemovida = null;
  let timerAviso = null;

  async function removerMateria(materia) {
    if (!materia || estado.materias.length <= MIN_MATERIAS) return;
    const indice = estado.materias.indexOf(materia);
    const nome = nomeDe(materia, indice);

    const card = cardDe(materia);
    card?.classList.add("saindo");
    await new Promise((r) => setTimeout(r, card ? 180 : 0));

    estado.materias.splice(estado.materias.indexOf(materia), 1);
    salvar();
    renderizar();

    ultimaRemovida = { materia, indice };
    mostrarAviso(`"${nome}" removida`, { desfazer: true });
  }

  let acaoDesfazer = null;

  function mostrarAviso(mensagem, { desfazer = false } = {}) {
    const aviso = $("aviso");
    acaoDesfazer = typeof desfazer === "function" ? desfazer : null;
    $("aviso-texto").textContent = mensagem;
    $("aviso-desfazer").hidden = !desfazer;
    aviso.hidden = false;
    aviso.classList.remove("saindo");
    clearTimeout(timerAviso);
    timerAviso = setTimeout(esconderAviso, 6000);
  }

  function esconderAviso() {
    const aviso = $("aviso");
    clearTimeout(timerAviso);
    aviso.classList.add("saindo");
    setTimeout(() => {
      if (aviso.classList.contains("saindo")) aviso.hidden = true;
    }, 200);
    ultimaRemovida = null;
    acaoDesfazer = null;
  }

  $("aviso-desfazer").addEventListener("click", () => {
    if (acaoDesfazer) {
      const acao = acaoDesfazer;
      esconderAviso();
      acao();
      return;
    }
    if (!ultimaRemovida || estado.materias.length >= MAX_MATERIAS) {
      esconderAviso();
      return;
    }
    const { materia, indice } = ultimaRemovida;
    estado.materias.splice(Math.min(indice, estado.materias.length), 0, materia);
    salvar();
    renderizar();
    esconderAviso();
    cardDe(materia)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });


  const ICONES = {
    lixeira: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    apagar: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    importar: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  };

  function confirmar({ titulo, texto, acao = "Confirmar", icone = "lixeira", perigo = true }) {
    const d = $("confirm-dialog");
    $("confirm-titulo").textContent = titulo;
    $("confirm-texto").textContent = texto;
    $("confirm-ok").textContent = acao;
    $("confirm-ok").className = perigo ? "danger" : "primary";
    d.dataset.tom = perigo ? "perigo" : "normal";
    $("confirm-icone").innerHTML =
      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[icone] || ICONES.lixeira}</svg>`;

    d.returnValue = "";
    d.showModal();
    $("confirm-cancelar").focus();

    return new Promise((resolve) => {
      d.addEventListener("close", () => resolve(d.returnValue === "ok"), { once: true });
    });
  }

  $("confirm-cancelar").addEventListener("click", () => $("confirm-dialog").close("cancelar"));
  $("confirm-ok").addEventListener("click", () => $("confirm-dialog").close("ok"));

  $("meta").addEventListener("input", (e) => {
    estado.meta = e.target.value;
    salvar();
    atualizar();
  });

  const algumaNota = () =>
    estado.materias.some((m) => [...IDS, "as"].some((id) => String(m[id]).trim() !== ""));

  $("clear").addEventListener("click", async () => {
    if (algumaNota()) {
      const ok = await confirmar({
        titulo: "Limpar todas as notas?",
        texto: "As notas de todas as matérias serão apagadas. Os nomes das matérias continuam.",
        acao: "Limpar notas",
        icone: "apagar",
      });
      if (!ok) return;
    }
    estado.materias.forEach((m) => {
      IDS.forEach((id) => { m[id] = ""; });
      m.as = "";
      m.faltas = "";
      m.sim = null;
    });
    salvar();
    renderizar();
    lista.querySelector('[data-field="ac1"]')?.focus();
  });

  function mostrarPesos() {
    document.querySelectorAll("[data-peso]").forEach((el) => {
      el.textContent = `${formatarPorcentagem(estado.pesos[el.dataset.peso])}%`;
    });
    $("pesos-texto").textContent = IDS.map(
      (id) => `${ROTULOS[id]} ${formatarPorcentagem(estado.pesos[id])}%`,
    ).join(" · ");
  }

  const dialogoPesos = $("pesos-dialog");

  $("pesos-campos").innerHTML = IDS.map((id) => `
    <div class="peso-campo">
      <label for="peso-${id}">${ROTULOS[id]}</label>
      <input type="text" inputmode="decimal" id="peso-${id}" autocomplete="off">
      <span aria-hidden="true">%</span>
    </div>
  `).join("");

  const camposPeso = IDS.map((id) => $(`peso-${id}`));

  function validarPesos() {
    const valores = camposPeso.map((campo) => {
      const texto = campo.value.trim().replace(",", ".");
      const n = texto === "" ? NaN : Number(texto);
      const ok = Number.isFinite(n) && n >= 0 && n <= 100;
      campo.classList.toggle("invalid", !ok);
      return ok ? n : NaN;
    });

    const algumInvalido = valores.some(Number.isNaN);
    const soma = valores.reduce((t, v) => t + (Number.isNaN(v) ? 0 : v), 0);
    const somaCerta = Math.abs(soma - 100) < 0.01;
    const total = $("pesos-total");

    total.classList.toggle("erro", algumInvalido || !somaCerta);
    total.textContent = algumInvalido
      ? "Use valores de 0 a 100"
      : somaCerta
        ? "Total: 100%"
        : `Total: ${formatarPorcentagem(soma / 100)}% · precisa dar 100%`;

    $("pesos-salvar").disabled = algumInvalido || !somaCerta;
    return !algumInvalido && somaCerta ? valores : null;
  }

  function preencherPesos(pesos) {
    IDS.forEach((id, i) => { camposPeso[i].value = formatarPorcentagem(pesos[id]); });
    validarPesos();
  }

  $("open-pesos").addEventListener("click", () => {
    preencherPesos(estado.pesos);
    dialogoPesos.showModal();
  });
  camposPeso.forEach((c) => c.addEventListener("input", validarPesos));
  $("pesos-padrao").addEventListener("click", () => preencherPesos(PESOS_PADRAO));
  ["pesos-cancelar", "pesos-fechar"].forEach((id) =>
    $(id).addEventListener("click", () => dialogoPesos.close()));

  $("pesos-form").addEventListener("submit", (e) => {
    const valores = validarPesos();
    if (!valores) {
      e.preventDefault();
      return;
    }
    IDS.forEach((id, i) => { estado.pesos[id] = valores[i] / 100; });
    estado.materias.forEach((m) => { m.sim = null; });
    mostrarPesos();
    salvar();
    atualizar();
  });

  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("click", (e) => {
      if (e.target === d) d.close();
    });
  });

  function decodificar(texto) {
    const base = texto.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(base + "===".slice((base.length + 3) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  function lerLink() {
    const match = location.hash.match(/^#d=([\w-]+)$/);
    if (!match) return null;
    try {
      const c = decodificar(match[1]);
      if (!Array.isArray(c.s)) return null;
      return {
        subjects: c.s.map((linha) => {
          const [name, ac1, ac2, ag, af, as, asAlvo, faltas, , limite] = linha.map((v) => String(v ?? "").slice(0, 50));
          return { name, ac1, ac2, ag, af, as, asAlvo, faltas, limite };
        }),
        meta: String(c.m ?? "5,0").slice(0, 6),
        pesos: Array.isArray(c.p) ? Object.fromEntries(IDS.map((id, i) => [id, Number(c.p[i])])) : null,
      };
    } catch {
      return null;
    }
  }

  const logo = document.querySelector(".top .brand");

  const PALETAS = {
    oceano: ["#00336b", "#0091c9", "#9fe8ff"],
    vibe: ["#4b1aa8", "#d6168f", "#ffc2ec"],
    sunset: ["#c2321c", "#f5a524", "#ffe2b0"],
    menta: ["#05664a", "#3fcf8e", "#c8ffe3"],
    noite: ["#0b0d1c", "#2d3266", "#b9beff"],
  };
  let paletaAtual = "oceano";

  const FONTE = '"Geist", "Segoe UI", system-ui, sans-serif';
  const FONTES_IMAGEM = ["700 100px Geist", "600 40px Geist", "500 30px Geist", "400 30px Geist"];

  function retangulo(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function cortarTexto(ctx, texto, largura) {
    let t = texto;
    while (ctx.measureText(t).width > largura && t.length > 2) t = `${t.slice(0, -2)}…`;
    return t;
  }

  function texto(ctx, conteudo, x, y, { peso = 500, tamanho = 30, cor = "#fff", alinhar = "left", espaco = 0 } = {}) {
    ctx.font = `${peso} ${tamanho}px ${FONTE}`;
    ctx.fillStyle = cor;
    ctx.textAlign = alinhar;
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${espaco}px`;
    ctx.fillText(conteudo, x, y);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    ctx.textAlign = "left";
  }

  function pilula(ctx, x, y, conteudo, corPonto) {
    ctx.font = `600 30px ${FONTE}`;
    const w = ctx.measureText(conteudo).width + (corPonto ? 74 : 48);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    retangulo(ctx, x, y, w, 60, 30);
    ctx.fill();
    if (corPonto) {
      ctx.fillStyle = corPonto;
      ctx.beginPath();
      ctx.arc(x + 32, y + 30, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    texto(ctx, conteudo, x + (corPonto ? 52 : 24), y + 40, { peso: 600, tamanho: 30 });
    return w;
  }

  const COR_ESTADO = { ok: "#7CFFB2", warn: "#FFD66B", bad: "#FF9C9C" };

  function gerarImagem(resultados) {
    const W = 1080;
    const H = 1920;
    const PAD = 84;
    const [c1, c2, destaque] = PALETAS[paletaAtual];
    const suave = "rgba(255,255,255,0.7)";

    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d");

    const fundo = ctx.createLinearGradient(0, 0, W, H);
    fundo.addColorStop(0, c1);
    fundo.addColorStop(1, c2);
    ctx.fillStyle = fundo;
    ctx.fillRect(0, 0, W, H);

    [[W * 1.05, 120, 560, 0.28], [-80, H * 0.55, 620, 0.16], [W * 0.8, H * 1.02, 520, 0.18]].forEach(([x, y, r, a]) => {
      const luz = ctx.createRadialGradient(x, y, 0, x, y, r);
      luz.addColorStop(0, `rgba(255,255,255,${a})`);
      luz.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = luz;
      ctx.fillRect(0, 0, W, H);
    });

    const sombra = ctx.createLinearGradient(0, H * 0.45, 0, H);
    sombra.addColorStop(0, "rgba(0,0,0,0)");
    sombra.addColorStop(1, "rgba(0,0,0,0.28)");
    ctx.fillStyle = sombra;
    ctx.fillRect(0, 0, W, H);

    if (logo?.complete && logo.naturalWidth) {
      const lw = 170;
      const lh = (logo.naturalHeight / logo.naturalWidth) * lw;
      ctx.save();
      ctx.filter = "brightness(0) invert(1)";
      ctx.drawImage(logo, PAD, 104 - lh / 2, lw, lh);
      ctx.restore();
    }

    const hoje = new Date();
    const semestre = `${hoje.getFullYear()}.${hoje.getMonth() < 6 ? 1 : 2}`;
    ctx.font = `600 30px ${FONTE}`;
    const ws = ctx.measureText(semestre).width + 48;
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    retangulo(ctx, W - PAD - ws, 74, ws, 60, 30);
    ctx.fill();
    texto(ctx, semestre, W - PAD - ws / 2, 114, { peso: 600, tamanho: 30, alinhar: "center" });

    const completas = resultados.filter((r) => r.completa);
    const geral = completas.length ? completas.reduce((t, r) => t + r.media, 0) / completas.length : null;

    texto(ctx, "MINHA MÉDIA GERAL", PAD, 300, { peso: 600, tamanho: 30, cor: destaque, espaco: 4 });
    texto(ctx, geral === null ? "—" : formatar(geral), PAD - 8, 540, { peso: 700, tamanho: 260, espaco: -10 });

    const barraW = W - PAD * 2;

    const conta = { ok: 0, warn: 0, bad: 0 };
    resultados.forEach((r) => { if (r.grupo in conta) conta[r.grupo]++; });
    const chips = [
      [conta.ok, conta.ok === 1 ? "aprovada" : "aprovadas", COR_ESTADO.ok],
      [conta.warn, conta.warn === 1 ? "depende da AF" : "dependem da AF", COR_ESTADO.warn],
      [conta.bad, "em risco", COR_ESTADO.bad],
    ].filter(([n]) => n > 0);
    let xc = PAD;
    chips.forEach(([n, rotulo, cor]) => { xc += pilula(ctx, xc, 640, `${n} ${rotulo}`, cor) + 14; });

    const comNota = (m) => [...IDS, "as"].some((id) => String(m[id]).trim() !== "");
    let itens = resultados.map((r, i) => ({ r, m: estado.materias[i], i }));
    if (itens.some(({ m }) => comNota(m))) itens = itens.filter(({ m }) => comNota(m));

    const topoLista = 830;
    const fimLista = H - 190;
    const n = itens.length;
    const gap = n > 8 ? 12 : 18;
    const alturaMax = 190;
    const altura = Math.min(alturaMax, (fimLista - topoLista - gap * (n - 1)) / n);
    const esc = Math.max(0.58, altura / alturaMax);
    const totalLista = n * altura + (n - 1) * gap;
    const inicio = topoLista + Math.max(0, (fimLista - topoLista - totalLista) / 2);

    texto(ctx, "MATÉRIAS", PAD, inicio - 34, { peso: 600, tamanho: 26, cor: destaque, espaco: 4 });
    texto(ctx, `${n} ${n === 1 ? "matéria" : "matérias"}`, W - PAD, inicio - 34, { peso: 500, tamanho: 26, cor: suave, alinhar: "right" });

    itens.forEach(({ r, m, i: original }, k) => {
      const y = inicio + k * (altura + gap);
      const cor = COR_ESTADO[r.estado] || "rgba(255,255,255,0.55)";

      ctx.fillStyle = "rgba(255,255,255,0.11)";
      retangulo(ctx, PAD, y, barraW, altura, 30 * esc);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 2;
      retangulo(ctx, PAD + 1, y + 1, barraW - 2, altura - 2, 30 * esc);
      ctx.stroke();

      const xIn = PAD + 40 * esc;
      const xFim = W - PAD - 40 * esc;

      ctx.font = `700 ${78 * esc}px ${FONTE}`;
      const media = formatar(r.media);
      const wMedia = ctx.measureText(media).width;
      texto(ctx, media, xFim, y + altura * 0.5 + 10 * esc, { peso: 700, tamanho: 78 * esc, alinhar: "right", espaco: -2 });
      const ySituacao = y + altura * 0.5 + 50 * esc;
      texto(ctx, r.texto, xFim, ySituacao, { peso: 600, tamanho: 24 * esc, cor: "rgba(255,255,255,0.9)", alinhar: "right" });
      ctx.font = `600 ${24 * esc}px ${FONTE}`;
      ctx.fillStyle = cor;
      ctx.beginPath();
      ctx.arc(xFim - ctx.measureText(r.texto).width - 16 * esc, ySituacao - 8 * esc, 7 * esc, 0, Math.PI * 2);
      ctx.fill();

      const larguraNome = xFim - xIn - Math.max(wMedia, 220 * esc) - 30;
      ctx.font = `700 ${44 * esc}px ${FONTE}`;
      texto(ctx, cortarTexto(ctx, nomeDe(m, original), larguraNome), xIn, y + altura * 0.42, { peso: 700, tamanho: 44 * esc });

      const partes = IDS.map((id) => {
        const v = interpretarNota(m[id]);
        return `${ROTULOS[id]} ${v === null || Number.isNaN(v) ? "–" : formatar1(v)}`;
      });
      const as = interpretarNota(m.as);
      if (as !== null && !Number.isNaN(as)) partes.push(`AS ${formatar1(as)}`);
      ctx.font = `500 ${26 * esc}px ${FONTE}`;
      texto(ctx, cortarTexto(ctx, partes.join("  ·  "), larguraNome), xIn, y + altura * 0.42 + 46 * esc, { peso: 500, tamanho: 26 * esc, cor: suave });

      const by = y + altura - 22 * esc;
      const bw = xFim - xIn;
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      retangulo(ctx, xIn, by, bw, 6 * esc, 3 * esc);
      ctx.fill();
      ctx.fillStyle = cor;
      retangulo(ctx, xIn, by, Math.max(6, bw * Math.min(1, r.media / 10)), 6 * esc, 3 * esc);
      ctx.fill();
    });

    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.fillRect(PAD, H - 150, barraW, 2);
    texto(ctx, "calculadora-media-facens.vercel.app", PAD, H - 92, { peso: 600, tamanho: 30 });
    texto(ctx, "ferramenta não oficial", W - PAD, H - 92, { peso: 500, tamanho: 26, cor: suave, alinhar: "right" });

    return canvas;
  }

  const dialogoShare = $("share-dialog");
  let imagemAtual = null;

  async function atualizarPreview() {
    try {
      await Promise.all(FONTES_IMAGEM.map((f) => document.fonts.load(f)));
    } catch {
    }
    await document.fonts.ready;
    const canvas = gerarImagem(atualizar());
    imagemAtual = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    const preview = $("share-preview");
    if (preview.src.startsWith("blob:")) URL.revokeObjectURL(preview.src);
    preview.src = URL.createObjectURL(imagemAtual);
  }

  $("share-paletas").innerHTML = Object.entries(PALETAS).map(([nome, [a, b]]) => `
    <button type="button" class="paleta" data-paleta="${nome}" aria-label="Cor ${nome}"
      style="background: linear-gradient(135deg, ${a}, ${b})"></button>
  `).join("");

  $("share-paletas").addEventListener("click", (e) => {
    const botao = e.target.closest("[data-paleta]");
    if (!botao) return;
    paletaAtual = botao.dataset.paleta;
    document.querySelectorAll(".paleta").forEach((p) =>
      p.setAttribute("aria-pressed", String(p === botao)));
    atualizarPreview();
  });

  $("share").addEventListener("click", async () => {
    document.querySelectorAll(".paleta").forEach((p) =>
      p.setAttribute("aria-pressed", String(p.dataset.paleta === paletaAtual)));
    await atualizarPreview();

    const arquivo = new File([imagemAtual], "minhas-medias.png", { type: "image/png" });
    $("share-nativo").hidden = !(navigator.canShare && navigator.canShare({ files: [arquivo] }));

    dialogoShare.showModal();
  });

  $("share-fechar").addEventListener("click", () => dialogoShare.close());

  $("share-baixar").addEventListener("click", () => {
    if (!imagemAtual) return;
    const a = document.createElement("a");
    a.href = $("share-preview").src;
    a.download = "minhas-medias.png";
    a.click();
  });

  $("share-nativo").addEventListener("click", async () => {
    const arquivo = new File([imagemAtual], "minhas-medias.png", { type: "image/png" });
    try {
      await navigator.share({ files: [arquivo], title: "Minhas médias" });
    } catch {
    }
  });

  const TESSERACT_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
  const dialogoImport = $("import-dialog");
  let importadas = [];

  function carregarTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = TESSERACT_URL;
      s.onload = () => ok(window.Tesseract);
      s.onerror = () => falha(new Error("Não foi possível carregar o leitor de imagem."));
      document.head.append(s);
    });
  }

  const RE_NOTA = /(?<![\d,.])(\d{1,3}(?:[.,]\d{1,2})?)(?![\d])/g;

  const RE_ROTULO = /\b(A\s?C\s?[1Il|]|A\s?C\s?2|A\s?G|A\s?F|A\s?S)\b[\s:;\-'"’`.]*(\d{1,3}(?:[.,]\d{1,2})?|-|—)?/gi;

  function rotuloParaCampo(r) {
    const t = r.replace(/\s/g, "").toUpperCase().replace(/[IL|]/g, "1");
    return { AC1: "ac1", AC2: "ac2", AG: "ag", AF: "af", AS: "as" }[t] || null;
  }

  function normalizarNota(valor) {
    let t = String(valor).replace(/[^\d,.]/g, "").replace(".", ",");
    if (!t) return "";
    if (!t.includes(",")) {
      if (t.length === 2 && t !== "10") t = `${t[0]},${t[1]}`;
      else if (t.length === 3 && t.startsWith("10")) t = `10,${t[2]}`;
    }
    const n = Number(t.replace(",", "."));
    return Number.isFinite(n) && n >= 0 && n <= 10 ? t : "";
  }

  const PALAVRAS_IGNORADAS =
    /^(nota|notas|m[eé]dia|frequ[eê]ncia|faltas?|situa[cç][aã]o|boletim|disciplinas?|semestre|per[ií]odo|aprovado|reprovado|cursando|total)\b/i;

  const ehNome = (linha) => {
    const t = linha.replace(RE_ROTULO, "").trim();
    const letras = (t.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    const digitos = (t.match(/\d/g) || []).length;

    return letras >= 2 && digitos <= 2 && letras / t.replace(/\s/g, "").length >= 0.7 &&
      !PALAVRAS_IGNORADAS.test(t);
  };

  const limparNome = (t) =>
    t

      .replace(/(\s)([|!lI]{1,3})\s*$/, (_, espaco, r) => espaco + r.replace(/[|!l]/g, "I"))
      .replace(/[|_•·*>«»]+/g, " ")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 50);

  function interpretarTexto(texto) {
    const linhas = texto.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const materias = [];
    let atual = null;

    const nova = (nome) => {
      atual = { name: limparNome(nome), ac1: "", ac2: "", ag: "", af: "", as: "" };
      materias.push(atual);
    };

    linhas.forEach((linha) => {
      const rotulos = [...linha.matchAll(RE_ROTULO)];
      if (rotulos.length) {
        const antes = linha.slice(0, rotulos[0].index).trim();
        if (antes && ehNome(antes)) nova(antes);
        if (!atual) nova(`Matéria ${materias.length + 1}`);
        rotulos.forEach(([, rotulo, valor]) => {
          const campo = rotuloParaCampo(rotulo);
          if (campo && valor) atual[campo] = normalizarNota(valor);
        });
        return;
      }

      const numeros = [...linha.matchAll(RE_NOTA)]
        .map((n) => ({ ...n, nota: normalizarNota(n[1]) }))
        .filter((n) => n.nota !== "");
      if (numeros.length >= 2) {
        const antes = linha.slice(0, numeros[0].index).trim();
        if (antes && ehNome(antes)) nova(antes);
        else if (!atual) return;
        const vazios = IDS.filter((id) => atual[id] === "");
        numeros.slice(0, vazios.length).forEach((n, i) => {
          atual[vazios[i]] = n.nota;
        });
        return;
      }

      if (ehNome(linha)) nova(linha);
    });

    return materias
      .filter((m) => [...IDS, "as"].some((id) => m[id] !== ""))
      .slice(0, MAX_MATERIAS);
  }

  const ORDEM_APP = ["ac1", "ac2", "af", "as", "ag", null];

  function campoDoRotulo(texto) {
    const t = texto.toUpperCase().replace(/[^A-ZÉ0-9]/g, "");
    if (!t) return undefined;
    if (/^M[EÉ]D/.test(t)) return null;
    if (/^SUB|^AS$/.test(t)) return "as";
    if (/^AF/.test(t)) return "af";
    if (/^AG/.test(t)) return "ag";
    if (/^AC2/.test(t)) return "ac2";
    if (/^AC/.test(t)) return "ac1";
    return undefined;
  }

  const ehLinhaDeRotulos = (palavras) =>
    palavras.length >= 3 &&
    palavras.filter((p) => campoDoRotulo(p.text) !== undefined).length >= 2 &&
    !palavras.some((p) => /\d[,.]\d/.test(p.text));

  function valorDaCelula(texto) {
    const t = texto.trim();
    if (/^[-–—~_]+$/.test(t)) return "";
    if (/^[oO0][)\]]?$/.test(t)) return "0";
    return normalizarNota(t);
  }

  function interpretarColunas(data) {
    const linhas = (data.lines || [])
      .map((l) => ({ texto: l.text.trim(), palavras: (l.words || []).filter((w) => w.text.trim()) }))
      .filter((l) => l.texto);

    const materias = [];
    let atual = null;
    let colunas = null;

    const centro = (w) => (w.bbox.x0 + w.bbox.x1) / 2;

    linhas.forEach(({ texto, palavras }) => {
      if (ehLinhaDeRotulos(palavras)) {
        const ordenadas = [...palavras].sort((a, b) => centro(a) - centro(b));
        colunas = ordenadas.map((p, i) => {
          const lido = campoDoRotulo(p.text);

          return { campo: lido === undefined ? ORDEM_APP[i] ?? null : lido, x: centro(p) };
        });
        return;
      }

      if (colunas && atual) {
        const valores = palavras.map((p) => ({ v: valorDaCelula(p.text), bruto: p.text, x: centro(p) }));
        const pareceValores = valores.filter((v) => v.v !== "" || /^[-–—~_]+$/.test(v.bruto)).length >= Math.min(2, palavras.length);
        if (pareceValores) {
          valores.forEach(({ v, x }) => {
            const col = colunas.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
            if (col.campo && v !== "") atual[col.campo] = v;
          });
          colunas = null;
          return;
        }
      }

      if (ehNome(texto)) {
        atual = { name: limparNome(texto), ac1: "", ac2: "", ag: "", af: "", as: "" };
        materias.push(atual);
        colunas = null;
      }
    });

    return materias
      .filter((m) => [...IDS, "as"].some((id) => m[id] !== ""))
      .slice(0, MAX_MATERIAS);
  }

  const CAMPOS_IMPORT = ["ac1", "ac2", "af", "as", "ag"];
  const ROTULO_IMPORT = { ...ROTULOS, as: "Sub" };

  function mostrarRevisao() {
    const corpo = $("import-revisao");
    if (!importadas.length) {
      corpo.innerHTML = `<p class="import-vazio">Não encontrei matérias com notas nesse print. Tente um print mais nítido, só com a tela de notas.</p>`;
      $("import-aplicar").disabled = true;
      $("import-juntar").hidden = true;
      return;
    }

    corpo.innerHTML = `
      <div class="import-tabela" role="table">
        <div class="import-linha import-cab" role="row">
          <span role="columnheader">Matéria</span>
          ${CAMPOS_IMPORT.map((id) => `<span role="columnheader">${ROTULO_IMPORT[id]}</span>`).join("")}
          <span></span>
        </div>
        ${importadas.map((m, i) => `
          <div class="import-linha" role="row" data-i="${i}">
            <input type="text" data-k="name" value="${escaparHTML(m.name)}" aria-label="Nome">
            ${CAMPOS_IMPORT.map((id) => `<input type="text" inputmode="decimal" data-k="${id}" value="${escaparHTML(m[id])}" placeholder="—" aria-label="${ROTULO_IMPORT[id]}">`).join("")}
            <button type="button" class="icon-btn" data-remover="${i}" aria-label="Tirar da lista">${iconeX}</button>
          </div>
        `).join("")}
      </div>
    `;
    const n = `${importadas.length} ${importadas.length === 1 ? "matéria" : "matérias"}`;
    const temAtuais = algumaNota();
    $("import-aplicar").disabled = false;
    $("import-juntar").disabled = false;
    $("import-juntar").hidden = !temAtuais;
    $("import-aplicar").className = temAtuais ? "" : "primary";
    $("import-aplicar").textContent = temAtuais ? "Substituir tudo" : `Preencher ${n}`;
    $("import-juntar").textContent = `Juntar ${n} com as atuais`;
  }

  $("import-revisao").addEventListener("input", (e) => {
    const linha = e.target.closest("[data-i]");
    if (linha && e.target.dataset.k) importadas[Number(linha.dataset.i)][e.target.dataset.k] = e.target.value;
  });

  $("import-revisao").addEventListener("click", (e) => {
    const b = e.target.closest("[data-remover]");
    if (!b) return;
    importadas.splice(Number(b.dataset.remover), 1);
    mostrarRevisao();
  });

  function etapaImport(etapa) {
    dialogoImport.dataset.etapa = etapa;
  }

  async function abrirImagem(arquivo) {
    if (window.createImageBitmap) {
      try {
        return await createImageBitmap(arquivo);
      } catch {
      }
    }
    const url = URL.createObjectURL(arquivo);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const larguraDe = (img) => img.naturalWidth || img.width;
  const alturaDe = (img) => img.naturalHeight || img.height;

  async function prepararImagem(arquivo, maxPixels = 4_000_000) {
    const img = await abrirImagem(arquivo);
    const w = larguraDe(img);
    const h = alturaDe(img);
    let escala = Math.min(2, Math.max(1, 1400 / w));
    escala = Math.min(escala, Math.sqrt(maxPixels / (w * h)));

    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * escala));
    c.height = Math.max(1, Math.round(h * escala));
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    img.close?.();

    const dados = ctx.getImageData(0, 0, c.width, c.height);
    const px = dados.data;

    let soma = 0;
    for (let i = 0; i < px.length; i += 4 * 16) soma += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const escuro = soma / (px.length / (4 * 16)) < 110;
    const contraste = escuro ? 1.6 : 1.4;

    for (let i = 0; i < px.length; i += 4) {
      let y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      if (escuro) y = 255 - y;
      y = (y - 128) * contraste + 128;
      y = y < 0 ? 0 : y > 255 ? 255 : y;
      px[i] = px[i + 1] = px[i + 2] = y;
    }
    ctx.putImageData(dados, 0, 0);

    return new Promise((ok, falha) =>
      c.toBlob((b) => (b ? ok(b) : falha(new Error("imagem"))), "image/png"));
  }

  const mensagemDoErro = (erro) => String(erro?.message || erro || "");

  async function lerImagem(arquivo) {
    if (!arquivo || (arquivo.type && !arquivo.type.startsWith("image/"))) return;
    etapaImport("lendo");
    $("import-progresso").style.setProperty("--p", "0%");
    $("import-status").textContent = "Carregando o leitor…";
    const thumb = $("import-thumb");
    if (thumb.src.startsWith("blob:")) URL.revokeObjectURL(thumb.src);
    thumb.src = URL.createObjectURL(arquivo);

    let Tesseract;
    try {
      Tesseract = await carregarTesseract();
    } catch {
      etapaImport("inicio");
      $("import-erro").textContent =
        "Não consegui baixar o leitor de imagem. Confira a internet (ou se algum bloqueador de anúncios está barrando o site) e tente de novo.";
      return;
    }

    let worker;
    try {
      worker = await Tesseract.createWorker("por", 1, {
        logger: (m) => {
          if (m.status === "recognizing text") {
            $("import-status").textContent = `Lendo as notas… ${Math.round(m.progress * 100)}%`;
            $("import-progresso").style.setProperty("--p", `${m.progress * 100}%`);
          } else if (m.status) {
            $("import-status").textContent = "Preparando o leitor…";
          }
        },
      });

      let data;
      try {
        ({ data } = await worker.recognize(await prepararImagem(arquivo)));
      } catch {
        $("import-status").textContent = "Tentando de novo com a imagem menor…";
        ({ data } = await worker.recognize(await prepararImagem(arquivo, 1_500_000)));
      }


      importadas = interpretarColunas(data);
      if (!importadas.length) importadas = interpretarTexto(data.text);
      etapaImport("revisar");
      mostrarRevisao();
    } catch (erro) {
      etapaImport("inicio");
      const detalhe = mensagemDoErro(erro);
      const rede = /network|fetch|load|failed to fetch|traineddata/i.test(detalhe);
      $("import-erro").textContent = rede
        ? "Não consegui baixar os arquivos do leitor. Confira a internet e tente de novo."
        : `Não consegui ler esse print. Tente um print só da tela de notas. (Detalhe: ${detalhe || "erro desconhecido"})`;
    } finally {
      worker?.terminate().catch(() => {});
    }
  }

  function abrirImport() {
    etapaImport("inicio");
    $("import-erro").textContent = "";
    $("import-arquivo").value = "";
    dialogoImport.showModal();
  }

  $("import").addEventListener("click", () => {
    if (!prefs.tutorialVisto) {
      abrirTutorial({ depois: "importar" });
      return;
    }
    abrirImport();
  });

  const dialogoTutorial = $("tutorial-dialog");
  const TOTAL_PASSOS = 4;
  let passoTutorial = 1;
  let tutorialDepois = null;

  function irParaPasso(n) {
    passoTutorial = Math.min(TOTAL_PASSOS, Math.max(1, n));
    dialogoTutorial.dataset.passo = passoTutorial;
    dialogoTutorial.querySelector(".tut-passos").scrollTop = 0;
    dialogoTutorial.querySelectorAll(".tut-passo").forEach((li) => {
      li.hidden = Number(li.dataset.n) !== passoTutorial;
    });
    dialogoTutorial.querySelectorAll("[data-ir]").forEach((b) => {
      b.setAttribute("aria-current", String(Number(b.dataset.ir) === passoTutorial));
    });
    $("tutorial-voltar").hidden = passoTutorial === 1;
    $("tutorial-proximo").textContent = passoTutorial < TOTAL_PASSOS
      ? "Próximo"
      : tutorialDepois === "importar" ? "Escolher print" : "Entendi";
  }

  function abrirTutorial({ depois = null } = {}) {
    tutorialDepois = depois;
    irParaPasso(1);
    dialogoTutorial.showModal();
    $("tutorial-proximo").focus();
  }

  function concluirTutorial() {
    prefs.tutorialVisto = true;
    salvarPrefs();
    dialogoTutorial.close("fim");
  }

  $("tutorial-abrir").addEventListener("click", () => {
    dialogoImport.close();
    abrirTutorial({ depois: "importar" });
  });

  $("tutorial-proximo").addEventListener("click", () => {
    if (passoTutorial < TOTAL_PASSOS) irParaPasso(passoTutorial + 1);
    else concluirTutorial();
  });
  $("tutorial-voltar").addEventListener("click", () => irParaPasso(passoTutorial - 1));
  $("tutorial-fechar").addEventListener("click", concluirTutorial);
  dialogoTutorial.querySelectorAll("[data-ir]").forEach((b) =>
    b.addEventListener("click", () => irParaPasso(Number(b.dataset.ir))));

  dialogoTutorial.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") irParaPasso(passoTutorial + 1);
    if (e.key === "ArrowLeft") irParaPasso(passoTutorial - 1);
  });
  let toqueX = null;
  dialogoTutorial.addEventListener("touchstart", (e) => { toqueX = e.touches[0].clientX; }, { passive: true });
  dialogoTutorial.addEventListener("touchend", (e) => {
    if (toqueX === null) return;
    const dx = e.changedTouches[0].clientX - toqueX;
    toqueX = null;
    if (Math.abs(dx) > 50) irParaPasso(passoTutorial + (dx < 0 ? 1 : -1));
  });

  dialogoTutorial.addEventListener("close", () => {
    prefs.tutorialVisto = true;
    salvarPrefs();
    if (tutorialDepois === "importar") {
      tutorialDepois = null;
      abrirImport();
    }
  });

  $("import-fechar").addEventListener("click", () => dialogoImport.close());
  $("import-voltar").addEventListener("click", () => etapaImport("inicio"));
  $("import-arquivo").addEventListener("change", (e) => lerImagem(e.target.files[0]));

  const zona = $("import-zona");
  ["dragenter", "dragover"].forEach((ev) => zona.addEventListener(ev, (e) => {
    e.preventDefault();
    zona.classList.add("arrastando");
  }));
  ["dragleave", "drop"].forEach((ev) => zona.addEventListener(ev, () => zona.classList.remove("arrastando")));
  zona.addEventListener("drop", (e) => {
    e.preventDefault();
    lerImagem(e.dataTransfer.files[0]);
  });

  document.addEventListener("paste", (e) => {
    if (!dialogoImport.open || dialogoImport.dataset.etapa !== "inicio") return;
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith("image/"));
    if (item) lerImagem(item.getAsFile());
  });

  $("import-juntar").addEventListener("click", () => {
    const lidas = importadas.filter((m) => m.name.trim() || IDS.some((id) => m[id] !== ""));
    if (!lidas.length) return;
    dialogoImport.close();

    const vazia = (m) => !m.name.trim() && ![...IDS, "as"].some((id) => String(m[id]).trim() !== "");
    estado.materias = estado.materias.filter((m) => !vazia(m));

    let atualizadas = 0;
    let novas = 0;
    let sobraram = 0;
    lidas.forEach((lida) => {
      const existente = lida.name.trim() && estado.materias.find((m) => mesmaMateria(m.name, lida.name));
      if (existente) {
        CAMPOS_IMPORT.forEach((id) => {
          if (String(lida[id] ?? "").trim() !== "") existente[id] = lida[id];
        });
        atualizadas++;
      } else if (estado.materias.length < MAX_MATERIAS) {
        estado.materias.push(novaMateria(lida));
        novas++;
      } else {
        sobraram++;
      }
    });
    if (!estado.materias.length) estado.materias = [novaMateria()];

    salvar();
    renderizar();
    document.querySelector(".resumo").scrollIntoView({ behavior: "smooth", block: "start" });
    const partes = [];
    if (novas) partes.push(`${novas} ${novas === 1 ? "nova" : "novas"}`);
    if (atualizadas) partes.push(`${atualizadas} ${atualizadas === 1 ? "atualizada" : "atualizadas"}`);
    if (sobraram) partes.push(`${sobraram} não couberam (máx. ${MAX_MATERIAS})`);
    mostrarAviso(`Print juntado: ${partes.join(", ")}`);
  });

  $("import-aplicar").addEventListener("click", async () => {
    const lista2 = importadas.filter((m) => m.name.trim() || IDS.some((id) => m[id] !== ""));
    if (!lista2.length) return;

    dialogoImport.close();
    if (algumaNota()) {
      const ok = await confirmar({
        titulo: "Substituir suas matérias?",
        texto: `As matérias atuais serão trocadas pelas ${lista2.length} lidas do print.`,
        acao: "Substituir",
        icone: "importar",
      });
      if (!ok) {
        dialogoImport.showModal();
        return;
      }
    }

    estado.materias = lista2.map((m) => novaMateria(m));
    salvar();
    renderizar();
    document.querySelector(".resumo").scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const corTema = { light: "#e6e9ee", dark: "#0b0e13" };
  function aplicarTema(tema) {
    raiz.dataset.theme = tema;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", corTema[tema]);
  }
  aplicarTema(raiz.dataset.theme === "dark" ? "dark" : "light");
  $("theme").addEventListener("click", () => {
    aplicarTema(raiz.dataset.theme === "dark" ? "light" : "dark");
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    aplicarTema(e.matches ? "dark" : "light");
  });

  const appbar = document.querySelector(".appbar");
  const marcarRolagem = () => appbar.classList.toggle("rolou", scrollY > 8);
  addEventListener("scroll", marcarRolagem, { passive: true });
  marcarRolagem();

  const CHAVE_AGENDA = "calc-media-facens-agenda";

  const TIPOS = {
    ac1: "AC1",
    ac2: "AC2",
    af: "AF",
    as: "AS",
    ag: "AG",
    prova: "Prova",
    apresentacao: "Apresentação",
    trabalho: "Trabalho",
    outro: "Outro",
  };

  const DIAS_SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const DIAS_SEMANA_LONGO = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

  const doISO = (iso) => {
    const [a, m, d] = iso.split("-").map(Number);
    return new Date(a, m - 1, d);
  };
  const paraISO = (data) =>
    `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
  const hojeISO = () => paraISO(new Date());
  const somarDias = (data, n) => new Date(data.getFullYear(), data.getMonth(), data.getDate() + n);
  const diaMes = (data) => `${String(data.getDate()).padStart(2, "0")}/${String(data.getMonth() + 1).padStart(2, "0")}`;
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  function pascoa(ano) {
    const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
    const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const mes = Math.floor((h + l - 7 * m + 114) / 31);
    const dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(ano, mes - 1, dia);
  }

  const cacheFeriados = new Map();

  function feriadosDoAno(ano) {
    if (cacheFeriados.has(ano)) return cacheFeriados.get(ano);
    const p = pascoa(ano);
    const lista = [
      [new Date(ano, 0, 1), "Confraternização Universal"],
      [somarDias(p, -48), "Carnaval"],
      [somarDias(p, -47), "Carnaval"],
      [somarDias(p, -2), "Sexta-feira Santa"],
      [new Date(ano, 3, 21), "Tiradentes"],
      [new Date(ano, 4, 1), "Dia do Trabalho"],
      [somarDias(p, 60), "Corpus Christi"],
      [new Date(ano, 6, 9), "Revolução Constitucionalista"],
      [new Date(ano, 7, 15), "Aniversário de Sorocaba e Nossa Senhora da Ponte"],
      [new Date(ano, 8, 7), "Independência"],
      [new Date(ano, 9, 12), "Nossa Senhora Aparecida"],
      [new Date(ano, 10, 2), "Finados"],
      [new Date(ano, 10, 15), "Proclamação da República"],
      [new Date(ano, 10, 20), "Consciência Negra"],
      [new Date(ano, 11, 25), "Natal"],
    ];
    const mapa = new Map(lista.map(([d, nome]) => [paraISO(d), nome]));
    cacheFeriados.set(ano, mapa);
    return mapa;
  }

  const feriado = (data) => feriadosDoAno(data.getFullYear()).get(paraISO(data)) || null;
  const fimDeSemana = (data) => data.getDay() === 0 || data.getDay() === 6;
  const diaUtil = (data) => !fimDeSemana(data) && !feriado(data);

  function diasUteisAte(iso) {
    const alvo = doISO(iso);
    const hoje = doISO(hojeISO());
    if (alvo.getTime() === hoje.getTime()) return 0;
    if (alvo < hoje) return -1;
    let n = 0;
    for (let d = somarDias(hoje, 1); d <= alvo; d = somarDias(d, 1)) if (diaUtil(d)) n++;
    return n;
  }

  function quandoTexto(iso) {
    const corridos = Math.round((doISO(iso) - doISO(hojeISO())) / 86400000);
    if (corridos < 0) return "já passou";
    if (corridos === 0) return "hoje";
    if (corridos === 1) return "amanhã";
    const uteis = diasUteisAte(iso);
    if (uteis === 0) return `em ${corridos} dias`;
    return `em ${uteis} ${uteis === 1 ? "dia útil" : "dias úteis"}`;
  }

  function urgencia(iso) {
    const n = diasUteisAte(iso);
    if (n < 0) return "passou";
    if (n <= 2) return "bad";
    if (n <= 5) return "warn";
    return "ok";
  }

  const eventoValido = (e) =>
    e && typeof e.id === "string" && typeof e.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(e.data) && e.tipo in TIPOS;

  let agenda = (() => {
    try {
      const a = JSON.parse(localStorage.getItem(CHAVE_AGENDA) || "[]");
      return Array.isArray(a) ? a.filter(eventoValido) : [];
    } catch {
      return [];
    }
  })();

  function salvarAgenda() {
    try { localStorage.setItem(CHAVE_AGENDA, JSON.stringify(agenda)); } catch {}
  }

  const ordenarAgenda = () => agenda.sort((a, b) => a.data.localeCompare(b.data) || (a.criado || 0) - (b.criado || 0));
  const tituloEvento = (e) => [TIPOS[e.tipo], e.materia].filter(Boolean).join(" · ");
  const proximosEventos = () => {
    const hoje = hojeISO();
    return ordenarAgenda().filter((e) => e.data >= hoje);
  };

  const ICONE_CALENDARIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';

  function desenharFinais(proximos) {
    const bloco = $("finais");
    const { meta } = lerMeta();
    const itens = [];
    estado.materias.forEach((m, i) => {
      const r = avaliarMateria(m, meta);
      const tipo = r.grupo === "warn" && r.sim ? "af" : r.texto === "Faça a AS" ? "as" : null;
      if (!tipo) return;
      const nome = nomeDe(m, i);
      const evento = proximos.find((e) => e.tipo === tipo && e.materia && mesmaMateria(e.materia, nome));
      itens.push({ m, nome, tipo, precisa: Math.ceil(r.precisa * 100 - 1e-9) / 100, evento });
    });

    bloco.hidden = !itens.length;
    if (!itens.length) return;

    itens.sort((a, b) =>
      (a.evento ? 0 : 1) - (b.evento ? 0 : 1)
      || (a.evento && b.evento ? a.evento.data.localeCompare(b.evento.data) : 0)
      || b.precisa - a.precisa);

    const af = itens.filter((x) => x.tipo === "af").length;
    const as = itens.length - af;
    $("finais-resumo").textContent = `${[af && `${af} ${af === 1 ? "AF" : "AFs"}`, as && `${as} ${as === 1 ? "AS" : "ASs"}`].filter(Boolean).join(" e ")} pela frente`;

    $("finais-lista").innerHTML = itens.map(({ m, nome, tipo, precisa, evento }) => {
      const nivel = precisa >= 7 ? "bad" : precisa >= 5 ? "warn" : "ok";
      let quando = "Sem data marcada";
      if (evento) {
        const d = doISO(evento.data);
        quando = `${maiuscula(DIAS_SEMANA[d.getDay()])}, ${diaMes(d)} · ${quandoTexto(evento.data)}`;
      }
      return `
        <li class="final" data-nivel="${nivel}"${evento ? ` data-urgencia="${urgencia(evento.data)}"` : ""}>
          <button type="button" class="final-abrir" data-final="${m.id}">
            <span class="final-linha"><span class="ag-tipo" data-tipo="${tipo}">${TIPOS[tipo]}</span><span class="final-nome">${escaparHTML(nome)}</span></span>
            <small class="final-quando">${escaparHTML(quando)}</small>
          </button>
          <span class="final-precisa"><small>precisa</small><b>${formatar(precisa)}</b></span>
          ${evento ? "" : `<button type="button" class="final-marcar" data-marcar="${m.id}" data-tipo="${tipo}">Marcar data</button>`}
        </li>`;
    }).join("");
  }

  $("finais-lista").addEventListener("click", (e) => {
    const marcar = e.target.closest("[data-marcar]");
    if (marcar) {
      const m = estado.materias.find((x) => x.id === Number(marcar.dataset.marcar));
      if (!m) return;
      abrirAgenda({ materia: nomeDe(m, estado.materias.indexOf(m)) });
      if ($("agenda-tipo")) $("agenda-tipo").value = marcar.dataset.tipo;
      return;
    }
    const abrir = e.target.closest("[data-final]");
    if (!abrir) return;
    const m = estado.materias.find((x) => x.id === Number(abrir.dataset.final));
    const card = m && cardDe(m);
    if (!card) return;
    if (card.hidden) {
      prefs.foco = false;
      salvarPrefs();
      organizar();
    }
    if (celular.matches) alternarCard(card, true);
    card.scrollIntoView({ block: "center", behavior: "smooth" });
    card.classList.remove("destaque");
    void card.offsetWidth;
    card.classList.add("destaque");
  });

  function atualizarAgendaNosCards() {
    const proximos = proximosEventos();
    estado.materias.forEach((m, i) => {
      const linha = cardDe(m)?.querySelector('[data-out="agenda"]');
      if (!linha) return;
      const nome = nomeDe(m, i);
      const evento = proximos.find((e) => e.materia && mesmaMateria(e.materia, nome));
      linha.hidden = !evento;
      if (!evento) return;
      const d = doISO(evento.data);
      linha.dataset.urgencia = urgencia(evento.data);
      linha.setAttribute("aria-label", `${TIPOS[evento.tipo]} ${quandoTexto(evento.data)}. Abrir agenda`);
      linha.innerHTML = `${ICONE_CALENDARIO}<span><b>${escaparHTML(TIPOS[evento.tipo])}</b> ${quandoTexto(evento.data)}</span><small>${DIAS_SEMANA[d.getDay()]}, ${diaMes(d)}</small>`;
    });

    desenharSemana(proximos);
    desenharFinais(proximos);

    const prox = $("resumo-agenda");
    const primeiro = proximos[0];
    prox.hidden = !primeiro;
    if (primeiro) {
      prox.dataset.urgencia = urgencia(primeiro.data);
      prox.innerHTML = `${ICONE_CALENDARIO}<span>Próxima: <b>${escaparHTML(tituloEvento(primeiro))}</b> ${quandoTexto(primeiro.data)}</span>`;
    }
  }

  const dialogoAgenda = $("agenda-dialog");
  let mesVisivel = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  let diaSelecionado = hojeISO();

  function preencherMaterias(preferida = "") {
    const sel = $("agenda-materia");
    const nomes = [...new Set(estado.materias.map((m, i) => nomeDe(m, i)))];
    sel.innerHTML = `<option value="">Sem matéria</option>` +
      nomes.map((n) => `<option value="${escaparHTML(n)}">${escaparHTML(n)}</option>`).join("");
    const achada = preferida && nomes.find((n) => mesmaMateria(n, preferida));
    if (achada) sel.value = achada;
  }

  function avisoDaData() {
    const iso = $("agenda-data").value;
    const aviso = $("agenda-aviso");
    aviso.dataset.tom = "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      aviso.textContent = "";
      return;
    }
    const d = doISO(iso);
    const f = feriado(d);
    if (f) {
      aviso.textContent = `Atenção: ${diaMes(d)} é feriado (${f}).`;
      aviso.dataset.tom = "warn";
    } else if (fimDeSemana(d)) {
      aviso.textContent = `Atenção: ${diaMes(d)} cai num ${DIAS_SEMANA_LONGO[d.getDay()]}.`;
      aviso.dataset.tom = "warn";
    } else {
      aviso.textContent = `${maiuscula(DIAS_SEMANA_LONGO[d.getDay()])}, ${quandoTexto(iso)}.`;
    }
  }

  function desenharCalendario() {
    const ano = mesVisivel.getFullYear();
    const mes = mesVisivel.getMonth();
    $("cal-titulo").textContent = `${maiuscula(MESES[mes])} ${ano}`;

    const porDia = new Map();
    agenda.forEach((e) => {
      if (!porDia.has(e.data)) porDia.set(e.data, []);
      porDia.get(e.data).push(e);
    });

    const primeiro = new Date(ano, mes, 1);
    const inicio = somarDias(primeiro, -primeiro.getDay());
    const hoje = hojeISO();
    let html = DIAS_SEMANA.map((d) => `<span class="cal-semana" aria-hidden="true">${d.charAt(0).toUpperCase()}</span>`).join("");

    for (let i = 0; i < 42; i++) {
      const d = somarDias(inicio, i);
      if (i % 7 === 0 && i > 0 && d.getMonth() !== mes) break;
      const iso = paraISO(d);
      const f = feriado(d);
      const eventos = porDia.get(iso) || [];
      const classes = [
        "cal-dia",
        d.getMonth() !== mes && "fora",
        !diaUtil(d) && "folga",
        f && "feriado",
        iso === hoje && "hoje",
        iso === diaSelecionado && "selecionado",
      ].filter(Boolean).join(" ");
      const rotulo = [
        `${d.getDate()} de ${MESES[d.getMonth()]}`,
        f && `feriado: ${f}`,
        eventos.length && eventos.map(tituloEvento).join(", "),
      ].filter(Boolean).join(" · ");
      html += `<button type="button" class="${classes}" data-dia="${iso}" aria-label="${escaparHTML(rotulo)}"${f ? ` title="${escaparHTML(f)}"` : ""}>${d.getDate()}${
        eventos.length ? `<span class="cal-pontos">${eventos.slice(0, 3).map((e) => `<i data-tipo="${e.tipo}"></i>`).join("")}</span>` : ""
      }</button>`;
    }
    $("cal-grade").innerHTML = html;
  }

  function htmlEvento(e) {
    const d = doISO(e.data);
    return `
      <li class="ag-item" data-urgencia="${urgencia(e.data)}" data-id="${escaparHTML(e.id)}">
        <span class="ag-data"><b>${d.getDate()}</b><small>${MESES[d.getMonth()].slice(0, 3)}</small></span>
        <div class="ag-info">
          <span class="ag-titulo"><span class="ag-tipo" data-tipo="${e.tipo}">${escaparHTML(TIPOS[e.tipo])}</span>${e.materia ? `<span class="ag-materia">${escaparHTML(e.materia)}</span>` : ""}</span>
          <small>${maiuscula(DIAS_SEMANA_LONGO[d.getDay()])}${e.descricao ? ` · ${escaparHTML(e.descricao)}` : ""}</small>
        </div>
        <span class="ag-quando">${quandoTexto(e.data)}</span>
        <button type="button" class="icon-btn" data-remover-evento="${escaparHTML(e.id)}" aria-label="Apagar ${escaparHTML(tituloEvento(e))}" title="Apagar">${iconeX}</button>
      </li>`;
  }

  function desenharLista() {
    const hoje = hojeISO();
    const futuros = ordenarAgenda().filter((e) => e.data >= hoje);
    const passados = agenda.filter((e) => e.data < hoje).reverse();

    $("ag-lista").innerHTML = futuros.length
      ? futuros.map(htmlEvento).join("")
      : `<li class="ag-vazio">Nada marcado. Escolha um dia no calendário e adicione a primeira avaliação.</li>`;

    $("ag-passados").hidden = passados.length === 0;
    $("ag-passados-n").textContent = passados.length;
    $("ag-lista-passados").innerHTML = passados.map(htmlEvento).join("");
  }

  function desenharAgenda() {
    desenharCalendario();
    desenharLista();
    avisoDaData();
  }

  function abrirAgenda({ materia = "" } = {}) {
    preencherMaterias(materia);
    if (!$("agenda-data").value) $("agenda-data").value = diaSelecionado;
    desenharAgenda();
    dialogoAgenda.showModal();
  }

  function irParaMes(delta) {
    mesVisivel = new Date(mesVisivel.getFullYear(), mesVisivel.getMonth() + delta, 1);
    desenharCalendario();
  }

  $("open-agenda").addEventListener("click", () => abrirAgenda());
  $("resumo-agenda").addEventListener("click", () => abrirAgenda());
  $("agenda-fechar").addEventListener("click", () => dialogoAgenda.close());
  $("cal-anterior").addEventListener("click", () => irParaMes(-1));
  $("cal-proximo").addEventListener("click", () => irParaMes(1));

  $("cal-grade").addEventListener("click", (e) => {
    const dia = e.target.closest("[data-dia]");
    if (!dia) return;
    diaSelecionado = dia.dataset.dia;
    $("agenda-data").value = diaSelecionado;
    const d = doISO(diaSelecionado);
    if (d.getMonth() !== mesVisivel.getMonth()) mesVisivel = new Date(d.getFullYear(), d.getMonth(), 1);
    desenharCalendario();
    avisoDaData();
  });

  $("agenda-data").addEventListener("input", () => {
    const iso = $("agenda-data").value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      diaSelecionado = iso;
      const d = doISO(iso);
      mesVisivel = new Date(d.getFullYear(), d.getMonth(), 1);
      desenharCalendario();
    }
    avisoDaData();
  });

  $("agenda-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const data = $("agenda-data").value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      $("agenda-aviso").textContent = "Escolha a data.";
      $("agenda-aviso").dataset.tom = "bad";
      $("agenda-data").focus();
      return;
    }
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    agenda.push({
      id,
      tipo: $("agenda-tipo").value,
      materia: $("agenda-materia").value,
      descricao: $("agenda-descricao").value.trim().slice(0, 60),
      data,
      criado: Date.now(),
    });
    salvarAgenda();
    $("agenda-descricao").value = "";
    desenharAgenda();
    atualizarAgendaNosCards();
    const novo = $("agenda-dialog").querySelector(`.ag-item[data-id="${id}"]`);
    novo?.classList.add("novo");
    novo?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  dialogoAgenda.addEventListener("click", (e) => {
    const botao = e.target.closest("[data-remover-evento]");
    if (!botao) return;
    agenda = agenda.filter((x) => x.id !== botao.dataset.removerEvento);
    salvarAgenda();
    desenharAgenda();
    atualizarAgendaNosCards();
  });

  const CHAVE_HISTORICO = "calc-media-facens-historico";

  function carregarHistorico() {
    try {
      const h = JSON.parse(localStorage.getItem(CHAVE_HISTORICO) || "[]");
      return Array.isArray(h) ? h.filter(semestreValido) : [];
    } catch {
      return [];
    }
  }

  function semestreValido(s) {
    return s && typeof s.nome === "string" && Array.isArray(s.materias) &&
      s.materias.every((m) => m && typeof m.name === "string" && Number.isFinite(m.media));
  }

  let historico = carregarHistorico();

  function salvarHistorico() {
    try { localStorage.setItem(CHAVE_HISTORICO, JSON.stringify(historico)); } catch {}
  }

  const semestreSugerido = () => {
    const hoje = new Date();
    return `${hoje.getFullYear()}.${hoje.getMonth() < 6 ? 1 : 2}`;
  };

  const mediaDe = (materias) =>
    materias.length ? materias.reduce((t, m) => t + m.media, 0) / materias.length : null;

  function graficoSemestres(pontos, meta) {
    const n = pontos.length;
    const W = Math.max(320, n * 58);
    const H = 172;
    const lado = 30;
    const topo = 30;
    const base = 132;
    const valores = [...pontos.map((p) => p.media), meta];
    const minimo = Math.max(0, Math.floor(Math.min(...valores)) - 1);
    const maximo = Math.min(10, Math.ceil(Math.max(...valores)) + 1);
    const x = (i) => (n === 1 ? W / 2 : lado + (i * (W - lado * 2)) / (n - 1));
    const y = (v) => base - ((Math.min(maximo, Math.max(minimo, v)) - minimo) / (maximo - minimo || 1)) * (base - topo);
    const caminho = (lista) => lista.map((p, k) => `${k ? "L" : "M"}${x(pontos.indexOf(p)).toFixed(1)} ${y(p.media).toFixed(1)}`).join(" ");
    const fechados = pontos.filter((p) => !p.atual);
    const atual = pontos.find((p) => p.atual);
    const ultimoFechado = fechados.at(-1);

    let svg = `<svg viewBox="0 0 ${W} ${H}" style="width:${n > 6 ? `${W}px` : "100%"}" role="img" aria-label="${escaparHTML(pontos.map((p) => `${p.nome}: ${formatar(p.media)}`).join("; "))}">`;
    svg += `<line class="sg-meta" x1="${lado - 14}" x2="${W - lado + 14}" y1="${y(meta)}" y2="${y(meta)}"/>`;
    svg += `<text class="sg-meta-texto" x="${W - lado + 14}" y="${y(meta) + 14}" text-anchor="end">mínima ${formatar1(meta)}</text>`;
    if (fechados.length > 1) svg += `<path class="sg-linha" d="${caminho(fechados)}"/>`;
    if (atual && ultimoFechado) svg += `<path class="sg-linha sg-tracejada" d="${caminho([ultimoFechado, atual])}"/>`;
    pontos.forEach((p, i) => {
      const passa = p.media >= meta - 1e-9;
      svg += `<circle class="sg-ponto${passa ? "" : " sg-abaixo"}${p.atual ? " sg-atual" : ""}" cx="${x(i)}" cy="${y(p.media)}" r="5"/>`;
      svg += `<text class="sg-valor" x="${x(i)}" y="${y(p.media) - 11}">${formatar(p.media)}</text>`;
      svg += `<text class="sg-nome" x="${x(i)}" y="${H - 14}">${escaparHTML(p.nome)}</text>`;
    });
    svg += "</svg>";

    let tendencia = "";
    if (n >= 2) {
      const ult = pontos[n - 1];
      const ant = pontos[n - 2];
      const dif = ult.media - ant.media;
      const sinal = Math.abs(dif) < 0.005 ? "igual" : dif > 0 ? "sobe" : "desce";
      const texto = sinal === "igual"
        ? `Igual a ${escaparHTML(ant.nome)}`
        : `${dif > 0 ? "▲" : "▼"} ${formatar(Math.abs(dif))} em relação a ${escaparHTML(ant.nome)}`;
      tendencia = `<p class="sg-tendencia" data-sinal="${sinal}">${texto}${ult.atual ? " · semestre atual até agora" : ""}</p>`;
    }
    return `<div class="sg-rolagem">${svg}</div>${tendencia}`;
  }

  function mostrarHistorico() {
    const { meta } = lerMeta();
    const todas = historico.flatMap((s) => s.materias);
    const cr = mediaDe(todas);

    $("cr-valor").textContent = cr === null ? "—" : formatar(cr);
    $("cr-detalhe").textContent = cr === null
      ? "Feche um semestre para começar o histórico"
      : `${todas.length} ${todas.length === 1 ? "matéria" : "matérias"} em ${historico.length} ${historico.length === 1 ? "semestre" : "semestres"}`;

    const grafico = $("sem-grafico");
    grafico.hidden = historico.length === 0;
    if (!grafico.hidden) {
      const pontos = historico.map((s) => ({ nome: s.nome, media: mediaDe(s.materias) ?? 0 }));
      const atuais = estado.materias.map((m) => avaliarMateria(m, meta)).filter((r) => r.completa);
      if (atuais.length) pontos.push({ nome: "Atual", media: mediaDe(atuais), atual: true });
      grafico.innerHTML = graficoSemestres(pontos, meta);
    }

    $("sem-lista").innerHTML = historico.length
      ? [...historico].reverse().map((s) => {
        const i = historico.indexOf(s);
        const media = mediaDe(s.materias);
        return `
          <li>
            <div>
              <b>${escaparHTML(s.nome)}</b>
              <small>${s.materias.map((m) => escaparHTML(m.name)).join(" · ")}</small>
            </div>
            <span class="sem-media">${media === null ? "—" : formatar(media)}</span>
            <button type="button" class="icon-btn" data-remover-semestre="${i}" aria-label="Apagar ${escaparHTML(s.nome)}" title="Apagar semestre">${iconeX}</button>
          </li>`;
      }).join("")
      : "";

    $("sem-nome").value ||= semestreSugerido();
  }

  $("open-semestres").addEventListener("click", () => {
    $("sem-nome").value = semestreSugerido();
    $("sem-erro").textContent = "";
    mostrarHistorico();
    $("semestres-dialog").showModal();
  });
  $("semestres-fechar").addEventListener("click", () => $("semestres-dialog").close());

  async function confirmarDentro(opcoes) {
    const d = $("semestres-dialog");
    d.close();
    const ok = await confirmar(opcoes);
    mostrarHistorico();
    d.showModal();
    return ok;
  }

  $("sem-fechar-atual").addEventListener("click", async () => {
    const { meta } = lerMeta();
    const fechadas = estado.materias
      .map((m, i) => ({ m, i, r: avaliarMateria(m, meta) }))
      .filter(({ r }) => r.completa)
      .map(({ m, i, r }) => ({ name: nomeDe(m, i), media: Math.round(r.media * 100) / 100, texto: r.texto }));

    if (!fechadas.length) {
      $("sem-erro").textContent = "Complete as 4 notas de pelo menos uma matéria para fechar o semestre.";
      return;
    }

    const nome = $("sem-nome").value.trim().slice(0, 20) || semestreSugerido();
    const ok = await confirmarDentro({
      titulo: `Fechar o semestre ${nome}?`,
      texto: `${fechadas.length} ${fechadas.length === 1 ? "matéria completa vai" : "matérias completas vão"} para o histórico e a calculadora começa um semestre novo, vazio.`,
      acao: "Fechar semestre",
      icone: "importar",
      perigo: false,
    });
    if (!ok) return;

    historico.push({ nome, data: new Date().toISOString().slice(0, 10), materias: fechadas });
    salvarHistorico();
    aplicarDados({ meta: estado.meta, pesos: estado.pesos });
    salvar();
    iniciar();
    $("sem-nome").value = "";
    mostrarHistorico();
  });

  $("sem-lista").addEventListener("click", async (e) => {
    const botao = e.target.closest("[data-remover-semestre]");
    if (!botao) return;
    const i = Number(botao.dataset.removerSemestre);
    const s = historico[i];
    if (!s) return;
    const ok = await confirmarDentro({
      titulo: `Apagar o semestre ${s.nome}?`,
      texto: "As médias dele saem do histórico e da média do curso. Não dá para desfazer.",
      acao: "Apagar",
      icone: "lixeira",
    });
    if (!ok) return;
    historico.splice(i, 1);
    salvarHistorico();
    mostrarHistorico();
  });

  $("backup-exportar").addEventListener("click", () => {
    const dados = {
      app: "calculadora-media-facens",
      versao: 1,
      exportado: new Date().toISOString(),
      atual: exportarDados(),
      historico,
      agenda,
    };
    const blob = new Blob([JSON.stringify(dados, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `media-facens-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  $("backup-arquivo").addEventListener("change", async (e) => {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;

    let dados;
    try {
      dados = JSON.parse(await arquivo.text());
    } catch {
      dados = null;
    }
    if (!dados || dados.app !== "calculadora-media-facens" || !Array.isArray(dados.atual?.subjects)) {
      $("sem-erro").textContent = "Esse arquivo não é um backup da calculadora.";
      return;
    }

    const ok = await confirmarDentro({
      titulo: "Restaurar este backup?",
      texto: "As notas, o histórico e a agenda deste navegador serão trocados pelos do arquivo.",
      acao: "Restaurar",
      icone: "importar",
    });
    if (!ok) return;

    aplicarDados(dados.atual);
    historico = Array.isArray(dados.historico) ? dados.historico.filter(semestreValido) : [];
    if (Array.isArray(dados.agenda)) {
      agenda = dados.agenda.filter(eventoValido);
      salvarAgenda();
    }
    salvar();
    salvarHistorico();
    iniciar();
    $("sem-erro").textContent = "";
    mostrarHistorico();
  });

  // ---------- Levar para outro aparelho (QR code e link, sem servidor) ----------

  const QR_URL = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js";
  const QR_SRI = "sha256-GK45n4EYK8nekW6cd7GV3yDMWNby1VpisIWimfG/F4A=";
  let promessaQR = null;

  function carregarQR() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    promessaQR ||= new Promise((ok, erro) => {
      const s = document.createElement("script");
      s.src = QR_URL;
      s.integrity = QR_SRI;
      s.crossOrigin = "anonymous";
      s.onload = () => (window.qrcode ? ok(window.qrcode) : erro(new Error("qr")));
      s.onerror = () => {
        promessaQR = null;
        erro(new Error("qr"));
      };
      document.head.append(s);
    });
    return promessaQR;
  }

  const paraBase64Url = (bytes) => {
    let bin = "";
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  };

  const deBase64Url = (texto) => {
    const base = texto.replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(atob(base + "===".slice((base.length + 3) % 4)), (c) => c.charCodeAt(0));
  };

  async function passarPorStream(bytes, stream) {
    const resposta = new Response(new Blob([bytes]).stream().pipeThrough(stream));
    return new Uint8Array(await resposta.arrayBuffer());
  }

  function pacoteParaLevar() {
    const d = exportarDados();
    const hoje = hojeISO();
    return {
      v: 1,
      s: d.subjects.map((m) => [m.name, m.ac1, m.ac2, m.ag, m.af, m.as, m.asAlvo, m.faltas, m.limite]),
      m: d.meta,
      p: IDS.map((id) => d.pesos[id]),
      g: agenda.filter((e) => e.data >= hoje).map((e) => [e.tipo, e.materia, e.data, e.descricao || ""]),
    };
  }

  async function gerarLinkLevar() {
    const json = new TextEncoder().encode(JSON.stringify(pacoteParaLevar()));
    let codigo;
    if ("CompressionStream" in window) {
      codigo = `z${paraBase64Url(await passarPorStream(json, new CompressionStream("deflate-raw")))}`;
    } else {
      codigo = `j${paraBase64Url(json)}`;
    }
    return `${location.origin}${location.pathname}#t=${codigo}`;
  }

  async function lerPacoteLevar(codigo) {
    const tipo = codigo[0];
    let bytes = deBase64Url(codigo.slice(1));
    if (tipo === "z") bytes = await passarPorStream(bytes, new DecompressionStream("deflate-raw"));
    const c = JSON.parse(new TextDecoder().decode(bytes));
    if (!c || c.v !== 1 || !Array.isArray(c.s)) throw new Error("pacote");
    const texto = (v) => String(v ?? "").slice(0, 60);
    return {
      dados: {
        subjects: c.s.slice(0, MAX_MATERIAS).map((l) => {
          const [name, ac1, ac2, ag, af, as, asAlvo, faltas, limite] = l.map(texto);
          return { name, ac1, ac2, ag, af, as, asAlvo, faltas, limite };
        }),
        meta: texto(c.m || "5,0").slice(0, 6),
        pesos: Array.isArray(c.p) ? Object.fromEntries(IDS.map((id, i) => [id, Number(c.p[i])])) : null,
        versao: 2,
      },
      agenda: Array.isArray(c.g)
        ? c.g.map(([tipo, materia, data, descricao], k) => ({
          id: `${Date.now().toString(36)}${k}`,
          tipo: texto(tipo),
          materia: texto(materia),
          data: texto(data),
          descricao: texto(descricao),
          criado: Date.now() + k,
        })).filter(eventoValido)
        : null,
    };
  }

  const dialogoLevar = $("levar-dialog");
  let linkLevar = "";

  async function abrirLevar() {
    $("levar-erro").hidden = true;
    $("levar-qr").innerHTML = "";
    $("levar-qr").hidden = false;
    $("levar-copiar").textContent = "Copiar link";
    $("levar-enviar").hidden = !navigator.share;
    dialogoLevar.showModal();

    linkLevar = await gerarLinkLevar();
    try {
      const qrcode = await carregarQR();
      const qr = qrcode(0, "L");
      qr.addData(linkLevar);
      qr.make();
      $("levar-qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    } catch (e) {
      $("levar-qr").hidden = true;
      $("levar-erro").hidden = false;
      $("levar-erro").textContent = String(e?.message || e).includes("overflow")
        ? "Tem coisa demais para caber num QR code. Use o link abaixo ou o backup em .json."
        : "Não consegui gerar o QR code agora (precisa de internet na primeira vez). Use o link abaixo.";
    }
  }

  $("levar-abrir").addEventListener("click", () => {
    $("semestres-dialog").close();
    abrirLevar();
  });
  $("levar-rodape").addEventListener("click", abrirLevar);
  $("levar-fechar").addEventListener("click", () => dialogoLevar.close());

  $("levar-copiar").addEventListener("click", async () => {
    if (!linkLevar) return;
    try {
      await navigator.clipboard.writeText(linkLevar);
      $("levar-copiar").textContent = "Link copiado ✓";
    } catch {
      $("levar-copiar").textContent = "Não deu para copiar";
    }
  });

  $("levar-enviar").addEventListener("click", async () => {
    if (!linkLevar) return;
    try {
      await navigator.share({ title: "Minhas notas", text: "Abrir minhas notas na calculadora", url: linkLevar });
    } catch {
    }
  });

  aplicarDados(carregarSalvo());

  const doLink = lerLink();
  const codigoLevar = location.hash.match(/^#t=([zj][\w-]+)$/)?.[1] || null;
  history.replaceState(null, "", location.pathname + location.search);

  function iniciar() {
    $("meta").value = estado.meta;
    renderizar();
    mostrarPesos();
  }

  $("ano").textContent = new Date().getFullYear();
  iniciar();

  if (doLink) {
    (async () => {
      const ok = !algumaNota() || await confirmar({
        titulo: "Abrir as notas deste link?",
        texto: "As notas salvas neste navegador serão substituídas pelas do link.",
        acao: "Abrir notas",
        icone: "link",
        perigo: false,
      });
      if (!ok) return;
      aplicarDados(doLink);
      salvar();
      iniciar();
    })();
  }

  if (codigoLevar) {
    (async () => {
      let pacote;
      try {
        pacote = await lerPacoteLevar(codigoLevar);
      } catch {
        mostrarAviso("Esse link de notas está incompleto ou corrompido.");
        return;
      }
      const temAgenda = agenda.length > 0;
      const ok = (!algumaNota() && !temAgenda) || await confirmar({
        titulo: "Trazer as notas do outro aparelho?",
        texto: "As notas e a agenda deste aparelho serão trocadas pelas do link.",
        acao: "Trazer notas",
        icone: "link",
        perigo: false,
      });
      if (!ok) return;
      aplicarDados(pacote.dados);
      if (pacote.agenda) {
        agenda = pacote.agenda;
        salvarAgenda();
      }
      salvar();
      iniciar();
      mostrarAviso("Notas trazidas do outro aparelho");
    })();
  }

  const VERSAO_NOVIDADES = "0.6.0";
  const dialogoNovidades = $("novidades-dialog");
  const marcarNovidades = () => {
    prefs.novidades = VERSAO_NOVIDADES;
    salvarPrefs();
  };
  dialogoNovidades.addEventListener("close", marcarNovidades);
  $("novidades-fechar").addEventListener("click", () => dialogoNovidades.close());
  $("novidades-ok").addEventListener("click", () => dialogoNovidades.close());
  $("novidades-rodape").addEventListener("click", () => dialogoNovidades.showModal());
  if (prefs.novidades !== VERSAO_NOVIDADES) {
    if (!prefs.tutorialVisto) {
      marcarNovidades();
    } else if (!doLink && !codigoLevar) {
      setTimeout(() => {
        if (!document.querySelector("dialog[open]")) dialogoNovidades.showModal();
      }, 900);
    }
  }

  let pedidoInstalar = null;
  const botoesInstalar = [$("instalar"), $("instalar-topo")];
  const jaInstalado = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const mostrarBotoesInstalar = (mostrar) => botoesInstalar.forEach((b) => { b.hidden = !mostrar; });
  mostrarBotoesInstalar(!jaInstalado());

  const dialogoInstalar = $("instalar-dialog");
  function mostrarPlataforma(qual) {
    dialogoInstalar.querySelectorAll("[data-plataforma]").forEach((el) => {
      if (el.matches("button")) el.setAttribute("aria-selected", String(el.dataset.plataforma === qual));
      else el.hidden = el.dataset.plataforma !== qual;
    });
  }
  function plataformaAtual() {
    const ua = navigator.userAgent;
    if (/iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "iphone";
    return "android";
  }

  let avisarPedido = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    pedidoInstalar = e;
    mostrarBotoesInstalar(true);
    avisarPedido?.();
  });

  const esperarPedido = (ms) => new Promise((ok) => {
    const t = setTimeout(ok, ms);
    avisarPedido = () => {
      clearTimeout(t);
      ok();
    };
  });

  botoesInstalar.forEach((b) => b.addEventListener("click", async () => {
    if (!pedidoInstalar && plataformaAtual() === "android") {
      b.disabled = true;
      await esperarPedido(2500);
      b.disabled = false;
      avisarPedido = null;
    }
    if (pedidoInstalar) {
      const pedido = pedidoInstalar;
      pedidoInstalar = null;
      pedido.prompt();
      try {
        const { outcome } = await pedido.userChoice;
        if (outcome === "accepted") mostrarBotoesInstalar(false);
      } catch {
      }
      return;
    }
    mostrarPlataforma(plataformaAtual());
    dialogoInstalar.showModal();
  }));

  dialogoInstalar.querySelector(".instalar-abas").addEventListener("click", (e) => {
    const aba = e.target.closest("[data-plataforma]");
    if (aba) mostrarPlataforma(aba.dataset.plataforma);
  });
  $("instalar-fechar").addEventListener("click", () => dialogoInstalar.close());
  $("instalar-ok").addEventListener("click", () => dialogoInstalar.close());

  window.addEventListener("appinstalled", () => {
    mostrarBotoesInstalar(false);
    if (dialogoInstalar.open) dialogoInstalar.close();
    mostrarAviso("App instalado ✓");
  });

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", async () => {
      try {
        await navigator.serviceWorker.register("sw.js");
        const pronto = await navigator.serviceWorker.ready;
        const urls = [
          location.pathname,
          ...[...document.querySelectorAll('link[rel="stylesheet"], link[rel="icon"], link[rel="manifest"], link[rel="apple-touch-icon"], script[src], img.brand')]
            .map((el) => el.href || el.src),
        ];
        pronto.active?.postMessage({ tipo: "guardar", urls });
      } catch {
      }
    });
  }
})();
