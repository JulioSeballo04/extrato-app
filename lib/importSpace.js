// "Trazer de outro espaço": copia para o espaço ativo os gastos de algumas
// pessoas de outro espaço (ex.: do "Meus gastos" de cada um para o espaço do
// casal), com os cartões e as listas que esses gastos usam. Funções puras:
// recebem os dados dos dois espaços e devolvem o que gravar.

import { entriesToCopy, cardFinder, DEFAULT_GROUP } from './ledger';

const norm = s => String(s || '').trim().toLowerCase();

// source/target: { people, cards, expenseGroups, cardTransactions, otherExpenses }.
// Lançamentos ocultos ficam de fora (não vêm em `source`): um presente
// escondido no espaço pessoal não pode aparecer no espaço compartilhado.
// - personIds: pessoas do espaço de origem cujos gastos vêm junto;
// - mode: 'fixed' | 'pending' | 'all' (ver entriesToCopy);
// - uid: quem está trazendo (vira o `createdBy` e pode ficar ligado à pessoa);
// - members: membros do espaço ativo (a ligação pessoa ↔ conta só vale para eles);
// - suffix: acrescentado ao nome de um cartão que já existe no espaço ativo
//   (o "Nubank" de cada um é outro cartão).
export function planImport(source, target, { personIds, mode, uid, members = [], suffix = '', newId }) {
  const cardOf = cardFinder(source.cards);
  const order = list => list.reduce((m, x) => Math.max(m, Number(x.order) || 0), 0);
  const out = { people: [], cards: [], expenseGroups: [], cardTransactions: [], otherExpenses: [] };

  // Pessoas: a mesma conta ou o mesmo nome já existente no espaço ativo é
  // reaproveitada; as demais são criadas.
  const personMap = new Map();
  let peopleOrder = order(target.people);
  for (const sp of source.people.filter(p => personIds.includes(p.id))) {
    const found = target.people.find(p => (sp.uid && p.uid === sp.uid)) || target.people.find(p => norm(p.name) === norm(sp.name));
    if (found) { personMap.set(sp.id, found.id); continue; }
    const linked = sp.uid && members.includes(sp.uid) && !target.people.some(p => p.uid === sp.uid);
    const np = { id: newId(), name: sp.name, salary: Number(sp.salary) || 0, order: ++peopleOrder, ...(linked ? { uid: sp.uid } : {}) };
    out.people.push(np);
    personMap.set(sp.id, np.id);
  }

  const entries = {
    cardTransactions: personIds.flatMap(id => entriesToCopy(source.cardTransactions, id, mode, cardOf)),
    otherExpenses: personIds.flatMap(id => entriesToCopy(source.otherExpenses, id, mode, cardOf)),
  };

  // Cartões usados pelos gastos trazidos: sempre um cartão novo (o de cada um é outro).
  const cardMap = new Map();
  const takenNames = new Set(target.cards.map(c => norm(c.name)));
  let cardsOrder = order(target.cards);
  for (const id of new Set(entries.cardTransactions.map(t => t.cardId))) {
    const sc = cardOf(id);
    if (!sc) continue;
    let name = sc.name;
    if (takenNames.has(norm(name)) && suffix) name = `${sc.name} (${suffix})`.slice(0, 60);
    takenNames.add(norm(name));
    const { id: _id, ...rest } = sc;
    const nc = { ...rest, id: newId(), name, order: ++cardsOrder };
    out.cards.push(nc);
    cardMap.set(id, nc.id);
  }

  // Listas fora do cartão: a de mesmo nome é reaproveitada; a padrão é a padrão.
  const groupMap = new Map();
  let groupsOrder = order(target.expenseGroups || []);
  for (const id of new Set(entries.otherExpenses.map(t => t.groupId).filter(g => g && g !== DEFAULT_GROUP))) {
    const sg = (source.expenseGroups || []).find(g => g.id === id);
    if (!sg) { groupMap.set(id, DEFAULT_GROUP); continue; }
    const found = (target.expenseGroups || []).find(g => g.id !== DEFAULT_GROUP && norm(g.name) === norm(sg.name));
    if (found) { groupMap.set(id, found.id); continue; }
    const ng = { id: newId(), name: sg.name, order: ++groupsOrder };
    out.expenseGroups.push(ng);
    groupMap.set(id, ng.id);
  }

  // Lançamentos: ids novos e vínculos (parcelas, divisão) refeitos entre as cópias.
  // A divisão só continua se todas as partes vieram; senão vira gasto de um só.
  const remap = new Map();
  const relink = key => { if (!remap.has(key)) remap.set(key, newId()); return remap.get(key); };
  for (const coll of ['cardTransactions', 'otherExpenses']) {
    const list = entries[coll];
    const parts = new Map();
    for (const t of list) if (t.splitGroupId) parts.set(t.splitGroupId, (parts.get(t.splitGroupId) || 0) + 1);
    out[coll] = list.map(t => {
      const { id: _id, coll: _c, visibleTo: _v, splitGroupId, splitCount, ...rest } = t;
      const keepSplit = splitGroupId && parts.get(splitGroupId) === Number(splitCount);
      return {
        ...rest,
        id: newId(),
        personId: personMap.get(t.personId),
        createdBy: uid,
        ...(coll === 'cardTransactions' ? { cardId: cardMap.get(t.cardId) } : {}),
        ...(coll === 'otherExpenses' ? { groupId: t.groupId && t.groupId !== DEFAULT_GROUP ? groupMap.get(t.groupId) : DEFAULT_GROUP } : {}),
        ...(rest.installmentGroupId ? { installmentGroupId: relink(`i:${rest.installmentGroupId}`) } : {}),
        ...(keepSplit ? { splitGroupId: relink(`s:${splitGroupId}`), splitCount } : {}),
      };
    }).filter(t => t.personId && (coll !== 'cardTransactions' || t.cardId));
  }
  return out;
}
