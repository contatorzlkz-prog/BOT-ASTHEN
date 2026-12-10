import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MEMBER_ROLE_ID, findMemberRole } from '../src/registration.js';

test('ID confirmado do cargo Membro corrige uma configuração antiga', () => {
  const currentRole = { id: DEFAULT_MEMBER_ROLE_ID, name: 'Membro' };
  const staleRole = { id: '1540000000000000000', name: 'Cargo antigo' };
  const roles = new Map([
    [staleRole.id, staleRole],
    [currentRole.id, currentRole]
  ]);

  assert.equal(findMemberRole({ cache: roles }, staleRole.id), currentRole);
});

test('mantém um cargo configurado válido quando o ID padrão não está presente', () => {
  const customRole = { id: '1550000000000000000', name: 'Acesso Membro' };
  const roles = new Map([[customRole.id, customRole]]);

  assert.equal(findMemberRole({ cache: roles }, customRole.id), customRole);
});

test('recupera o cargo pelo nome quando os IDs salvos não existem', () => {
  const memberRole = { id: '1560000000000000000', name: 'Membros' };
  const roles = new Map([[memberRole.id, memberRole]]);

  assert.equal(findMemberRole({ cache: roles }, '1540000000000000000'), memberRole);
});

test('não escolhe cargos parecidos cujo nome não seja Membro ou Membros', () => {
  const unrelatedRole = { id: '1570000000000000000', name: 'Ex-Membro' };
  const roles = new Map([[unrelatedRole.id, unrelatedRole]]);

  assert.equal(findMemberRole({ cache: roles }, '1540000000000000000'), null);
});


test('ignora ID antigo que aponta para um cargo não relacionado a Membro', () => {
  const staleRole = { id: '1580000000000000000', name: 'Cargo antigo' };
  const memberRole = { id: '1590000000000000000', name: 'Membro' };
  const roles = new Map([[staleRole.id, staleRole], [memberRole.id, memberRole]]);
  assert.equal(findMemberRole({ cache: roles }, staleRole.id), memberRole);
});
