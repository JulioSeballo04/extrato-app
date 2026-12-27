'use client';

import React, { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { loadSpaceData, newId, spaceStore, spaceDisplayName } from '../lib/spaces';
import { planImport } from '../lib/importSpace';
import { COPY_MODES } from '../lib/ledger';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// "Trazer gastos de outro espaço": junta no espaço ativo os gastos que cada um
// tem em outro espaço (ex.: o "Meus gastos" do Julio e o da Sofia no espaço
// do casal). Copia, não move: o espaço de origem continua como está.
export default function ImportFromSpace({ space, spaces, userId, target }) {
  const others = spaces.filter(s => s.id !== space.id);
  const [fromId, setFromId] = useState('');
  const [source, setSource] = useState(null); // dados do espaço de origem
  const [picked, setPicked] = useState([]);   // pessoas da origem
  const [mode, setMode] = useState('pending');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  async function choose(id) {
    setFromId(id); setSource(null); setPicked([]); setMessage(null);
    if (!id) return;
    setBusy(true);
    try {
      const d = await loadSpaceData(id);
      setSource(d);
      setPicked(d.people.map(p => p.id));
    } catch {
      setMessage({ type: 'error', text: 'Não foi possível ler esse espaço. Tente de novo.' });
    } finally {
      setBusy(false);
    }
  }

  const plan = useMemo(() => {
    if (!source || picked.length === 0) return null;
    let n = 0;
    const suffix = picked.length === 1 ? source.people.find(p => p.id === picked[0])?.name : spaceDisplayName(others.find(s => s.id === fromId), userId);
    return planImport(source, target, {
      personIds: picked, mode, uid: userId, members: space.members || [], suffix, newId: () => `tmp${++n}`,
    });
  }, [source, picked, mode, target, userId, space, fromId, others]);
  const count = plan ? plan.cardTransactions.length + plan.otherExpenses.length : 0;

  async function run() {
    const suffix = picked.length === 1 ? source.people.find(p => p.id === picked[0])?.name : spaceDisplayName(others.find(s => s.id === fromId), userId);
    const final = planImport(source, target, { personIds: picked, mode, uid: userId, members: space.members || [], suffix, newId });
    const store = spaceStore(space.id);
    setBusy(true); setMessage(null);
    try {
      // Pessoas, cartões e listas antes dos gastos que apontam para eles.
      await Promise.all(['people', 'cards', 'expenseGroups'].filter(c => final[c].length).map(c => store.setMany(c, final[c])));
      await Promise.all(['cardTransactions', 'otherExpenses'].filter(c => final[c].length).map(c => store.setMany(c, final[c])));
      const n = final.cardTransactions.length + final.otherExpenses.length;
      setMessage({ type: 'ok', text: `Pronto: ${plural(n, 'gasto trazido', 'gastos trazidos')} para “${space.name}”.` });
      setFromId(''); setSource(null); setPicked([]);
    } catch {
      setMessage({ type: 'error', text: 'Não foi possível trazer os gastos. Tente de novo.' });
    } finally {
      setBusy(false);
    }
  }

  const label = { fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' };
  const hint = { color: 'var(--text-muted)', fontSize: '0.75rem', margin: '0.4rem 0 0' };

  return (
    <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
      <div style={label}>Trazer gastos de outro espaço</div>
      <p style={{ ...hint, margin: '0 0 0.6rem' }}>
        Copia para “{space.name}” os gastos de outro espaço seu, com os cartões e as listas que eles usam.
        Para planejar a dois: cada um traz do próprio “Meus gastos”. O espaço de origem não muda.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        <label className="label-sm" style={{ flexWrap: 'wrap' }}>
          Trazer de
          <select value={fromId} onChange={e => choose(e.target.value)} aria-label="Trazer de" disabled={busy}>
            <option value="">Escolha um espaço</option>
            {others.map(s => <option key={s.id} value={s.id}>{spaceDisplayName(s, userId)}</option>)}
          </select>
        </label>

        {source && source.people.length === 0 && <span style={hint}>Esse espaço não tem pessoas nem gastos.</span>}
        {source && source.people.length > 0 && (
          <>
            <div role="group" aria-label="De quem" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="hint">De quem:</span>
              {source.people.map(p => {
                const on = picked.includes(p.id);
                return (
                  <button key={p.id} type="button" className="chip" aria-pressed={on}
                    onClick={() => setPicked(on ? picked.filter(x => x !== p.id) : [...picked, p.id])}>{p.name}</button>
                );
              })}
            </div>
            <div role="group" aria-label="O que trazer" style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="hint">O quê:</span>
              {COPY_MODES.map(m => (
                <button key={m.key} type="button" className="chip" aria-pressed={mode === m.key} onClick={() => setMode(m.key)}>{m.label}</button>
              ))}
            </div>
            <span style={hint}>
              {picked.length === 0 ? 'Escolha de quem trazer os gastos.' : count === 0 ? 'Nenhum gasto desse tipo para trazer.' : (
                <>
                  {count === 1 ? 'Vai ser trazido' : 'Vão ser trazidos'} {plural(count, 'gasto', 'gastos')}
                  {plan.cards.length > 0 && <>, com {plural(plan.cards.length, 'cartão novo', 'cartões novos')} ({plan.cards.map(c => c.name).join(', ')})</>}
                  {plan.people.length > 0 && <>; {plural(plan.people.length, 'pessoa nova', 'pessoas novas')}: {plan.people.map(p => p.name).join(', ')}</>}
                  . Quem tem o mesmo nome aqui recebe os gastos. Trazer de novo duplica os gastos.
                </>
              )}
            </span>
            <div>
              <button className="primary" type="button" disabled={busy || count === 0} onClick={run}>
                <Download size={14} /> Trazer {count > 0 ? plural(count, 'gasto', 'gastos') : 'gastos'}
              </button>
            </div>
          </>
        )}
        {message && (
          <span style={{ color: message.type === 'ok' ? 'var(--success)' : 'var(--danger)', fontSize: '0.82rem' }}>{message.text}</span>
        )}
      </div>
    </div>
  );
}
