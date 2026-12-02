// Dados de DEMONSTRAÇÃO do modo simples (só para ambiente local/teste).
// NÃO rode em produção: cria funcionários fictícios com códigos fixos.
//
//   npm run seed && npm run seed:demo
//
// Códigos de acesso do portal (/colaborador):
//   Ana Demo (CLT)      -> 111111
//   Bruno Demo (PJ)     -> 222222
//   Carla Demo (CLT)    -> 333333
//   Diego Demo (PJ)     -> 444444
//   Elisa Demo (CLT)    -> 555555
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient, type ContractType } from "@prisma/client";

if (process.env.NODE_ENV === "production") {
  console.error("seed-demo-simples: recusado em produção.");
  process.exit(1);
}

const prisma = new PrismaClient();

const people: Array<{ name: string; contractType: ContractType; code: string }> = [
  { name: "Ana Demo", contractType: "CLT", code: "111111" },
  { name: "Bruno Demo", contractType: "PJ", code: "222222" },
  { name: "Carla Demo", contractType: "CLT", code: "333333" },
  { name: "Diego Demo", contractType: "PJ", code: "444444" },
  { name: "Elisa Demo", contractType: "CLT", code: "555555" }
];

async function main() {
  await prisma.appSettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  for (const person of people) {
    const existing = await prisma.employee.findFirst({ where: { name: person.name } });
    const data = {
      contractType: person.contractType,
      scheduleType: "MON_SUN" as const,
      accessCodeHash: await bcrypt.hash(person.code, 10),
      accessCodeUpdatedAt: new Date()
    };
    if (existing) await prisma.employee.update({ where: { id: existing.id }, data });
    else await prisma.employee.create({ data: { name: person.name, ...data } });
  }
  console.log(`Demo: ${people.length} funcionários prontos.`);
}

main().finally(() => prisma.$disconnect());
