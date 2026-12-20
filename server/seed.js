import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';

const { DATABASE_URL, SEED_PASSWORD } = process.env;
if (!SEED_PASSWORD || SEED_PASSWORD.length < 10) throw new Error('Add SEED_PASSWORD (10+ characters) to .env');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DATABASE_URL }) });

const names = ['Anil', 'Meera', 'Ravi', 'Sunita'];
const emails = ['bsk1', 'bsk2', 'ragoad1', 'ragoad2'].map(n => `${n}@example.com`);

async function seed(tx) {
  if (await tx.user.findFirst({ where: { email: { in: emails } } })) {
    for (const [i, e] of emails.entries()) await tx.user.updateMany({ where: { email: e }, data: { name: names[i] } });
    const us = await tx.user.findMany({ where: { email: { in: emails } }, include: { accounts: true } });
    const who = e => us.find(u => u.email === e);
    for (const e of [emails[1], emails[2]]) await tx.membership.updateMany({ where: { userId: who(e).id, role: 'member' }, data: { role: 'admin' } });
    await tx.txn.updateMany({ where: { accountId: who(emails[3]).accounts[0].id, direction: 'in' }, data: { accountId: who(emails[2]).accounts[0].id } });
    for (const [e, house, level] of [[emails[1], 'Ragoad', 'expenses'], [emails[2], 'BSK 2nd Stage', 'both']]) {
      const h = await tx.org.findFirst({ where: { name: house, type: 'house' } });
      if (h) { const key = { userId: who(e).id, orgId: h.id }; await tx.grant.upsert({ where: { userId_orgId: key }, create: { ...key, level }, update: { level } }); }
    }
    console.log('Sample data already exists. Usernames, roles and shared views updated.');
    return;
  }
  const pass = await bcrypt.hash(SEED_PASSWORD, 12);
  const group = await tx.org.create({ data: { type: 'group', name: 'Sample family' } });
  const house = name => tx.org.create({ data: { type: 'house', name, parentId: group.id } });
  const bsk = await house('BSK 2nd Stage');
  const ragoad = await house('Ragoad');

  // bsk1 joins the group (sees everything). The others join only their own house.
  const people = [
    { org: group, role: 'owner', home: bsk },
    { org: bsk, role: 'admin', home: bsk },
    { org: ragoad, role: 'admin', home: ragoad },
    { org: ragoad, role: 'member', home: ragoad },
  ];
  const accounts = [], users = [];
  for (const [i, p] of people.entries()) {
    const user = await tx.user.create({
      data: { email: emails[i], name: names[i], pass, memberships: { create: { orgId: p.org.id, role: p.role } } },
    });
    users.push(user);
    accounts.push(await tx.account.create({
      data: { orgId: p.home.id, ownerId: user.id, name: `${names[i]} bank`, sharing: 'shared' },
    }));
  }

  const entry = (who, day, amount, direction, category, counter) => ({
    accountId: accounts[who].id, date: new Date(`2026-12-${day}`), amount, direction, category,
    kind: counter ? 'interhouse' : 'normal', counterOrgId: counter?.id ?? null,
  });
  await tx.txn.createMany({ data: [
    entry(0, '01', 120000, 'in', 'Salary'),
    entry(0, '03', 30000, 'out', 'Rent'),
    entry(0, '05', 10000, 'out', 'Support', ragoad),
    entry(1, '01', 90000, 'in', 'Salary'),
    entry(1, '07', 12000, 'out', 'Groceries'),
    entry(1, '09', 4000, 'out', 'Utilities'),
    entry(2, '01', 80000, 'in', 'Salary'),
    entry(2, '05', 10000, 'in', 'Support', bsk),
    entry(2, '08', 15000, 'out', 'School fees'),
    entry(2, '02', 35000, 'in', 'Freelance'),
    entry(3, '06', 9000, 'out', 'Groceries'),
    entry(3, '10', 3000, 'out', 'Utilities'),
  ] });
  // Meera may view Ragoad's expenses; Ravi may view BSK 2nd Stage's expenses and income.
  await tx.grant.createMany({ data: [{ userId: users[1].id, orgId: ragoad.id, level: 'expenses' }, { userId: users[2].id, orgId: bsk.id, level: 'both' }] });
  console.log('Created:', emails.join(', '));
}

try { await db.$transaction(seed, { timeout: 30000 }); }
finally { await db.$disconnect(); }
