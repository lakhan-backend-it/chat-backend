ALTER TABLE "Chat"
  ALTER COLUMN "directKey" DROP NOT NULL,
  ADD COLUMN "name" TEXT,
  ADD COLUMN "ownerId" INTEGER REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "chat_shape" CHECK (
    ("directKey" IS NOT NULL AND "ownerId" IS NULL AND "name" IS NULL)
    OR ("directKey" IS NULL AND "ownerId" IS NOT NULL AND "name" IS NOT NULL AND length(trim("name")) BETWEEN 1 AND 100)
  );
