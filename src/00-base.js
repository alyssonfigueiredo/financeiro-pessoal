'use strict';
/* Financeiro Pessoal (PWA local-first), versão genérica.
   Cada pessoa instala a própria cópia: dados no aparelho e, se conectar os
   bancos, no servidor dela. Sem regras pessoais de ninguém. */
const $ = (s, el=document) => el.querySelector(s);
const fmt = v => (v<0?'-':'') + 'R$\u00a0' + Math.abs(v).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const MESES = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

