import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();

async function seed() {
  for (const name of ["Lakhan", "Rahul", "Aman"]) {
    const uid = "demo-" + name;
    console.log(
      await db.user.upsert({
        where: { uid },
        create: { uid, name },
        update: {},
      }),
    );
  }
}
seed().finally(() => db.$disconnect());
