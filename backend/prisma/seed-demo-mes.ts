// SIMULAÇÃO de um mês inteiro para ensaiar o fechamento (só local/teste).
// NÃO rode em produção. Depende de `npm run seed:demo` (funcionários Demo).
//
//   npx tsx prisma/seed-demo-mes.ts 2026-11
//
// Cria, de propósito, os problemas que o fechamento precisa pegar:
//   - dias sem resposta (Carla);
//   - uma contestação aberta (Ana);
//   - um PJ cadastrado como CLT (Diego) e todos com o tipo não confirmado;
//   - um desligamento no meio do mês (Elisa, dia 20).
// Valores esperados com tudo resolvido como está: ver o resumo impresso no fim.
import "dotenv/config";
import { PrismaClient, type ConfirmationStatus } from "@prisma/client";

if (process.env.NODE_ENV === "production") {
  console.error("seed-demo-mes: recusado em produção.");
  process.exit(1);
}

const prisma = new PrismaClient();
const month = process.argv[2] ?? "2026-11";
const [year, monthNumber] = month.split("-").map(Number);
const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
const d = (day: number) => new Date(Date.UTC(year, monthNumber - 1, day));

async function main() {
  const names = ["Ana Demo", "Bruno Demo", "Carla Demo", "Diego Demo", "Elisa Demo"];
  const employees = await prisma.employee.findMany({ where: { name: { in: names } } });
  if (employees.length !== names.length) throw new Error("Rode antes: npm run seed:demo");
  const byName = Object.fromEntries(employees.map((employee) => [employee.name, employee]));

  // Perfil de jornada realista e tipo ainda não conferido.
  await prisma.employee.updateMany({
    where: { id: { in: employees.map((employee) => employee.id) } },
    data: { scheduleType: "MON_FRI", workdays: null, admissionDate: new Date("2026-01-05T00:00:00Z"), contractConfirmedAt: null, status: "ACTIVE", terminationDate: null }
  });
  // Diego é PJ, mas foi cadastrado como CLT (erro que o checklist deve expor).
  await prisma.employee.update({ where: { id: byName["Diego Demo"].id }, data: { contractType: "CLT" } });
  // Elisa saiu no dia 20.
  await prisma.employee.update({ where: { id: byName["Elisa Demo"].id }, data: { status: "INACTIVE", terminationDate: d(20) } });

  const start = d(1);
  const end = d(days);
  await prisma.mealDispute.deleteMany({ where: { employeeId: { in: employees.map((e) => e.id) }, date: { gte: start, lte: end } } });
  await prisma.mealRecord.deleteMany({ where: { employeeId: { in: employees.map((e) => e.id) }, date: { gte: start, lte: end } } });
  await prisma.monthCycleVersion.deleteMany({ where: { month } });
  await prisma.monthCycle.deleteMany({ where: { month } });

  let period = await prisma.billingPeriod.findFirst({ where: { startDate: start, endDate: end } });
  period ??= await prisma.billingPeriod.create({ data: { label: `Simulação ${month}`, startDate: start, endDate: end } });

  const plan: Record<string, (day: number) => ConfirmationStatus | null> = {
    "Ana Demo": (day) => (day % 7 === 3 ? "NAO_PEGUEI" : "PEGUEI"),
    "Bruno Demo": (day) => (day % 5 === 0 ? "NAO_PEGUEI" : "PEGUEI"),
    "Carla Demo": (day) => (day === 11 || day === 12 || day === 25 ? null : "PEGUEI"), // 3 dias sem resposta
    "Diego Demo": () => "PEGUEI",
    "Elisa Demo": (day) => (day <= 20 ? "PEGUEI" : null)
  };
  const prices: Record<string, number> = { "Ana Demo": 8.5, "Bruno Demo": 12.5, "Carla Demo": 8.5, "Diego Demo": 8.5, "Elisa Demo": 8.5 };

  for (const name of names) {
    for (let day = 1; day <= days; day += 1) {
      const weekday = d(day).getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const status = plan[name](day);
      if (!status) continue;
      await prisma.mealRecord.create({
        data: {
          employeeId: byName[name].id,
          periodId: period.id,
          date: d(day),
          quantity: 1,
          confirmationStatus: status,
          confirmationSource: "SISTEMA",
          confirmedAt: new Date(d(day).getTime() + 15 * 3600_000),
          unitPrice: prices[name]
        }
      });
    }
  }

  await prisma.mealDispute.create({
    data: { employeeId: byName["Ana Demo"].id, date: d(10), message: "Dia 10 eu não peguei, estava em reunião externa." }
  });

  console.log(`Simulação de ${month} pronta: 3 dias sem resposta (Carla), 1 contestação (Ana), Diego PJ cadastrado como CLT, Elisa desligada no dia 20.`);
}

main().finally(() => prisma.$disconnect());
