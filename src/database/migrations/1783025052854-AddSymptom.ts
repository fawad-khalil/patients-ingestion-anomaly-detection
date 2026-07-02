import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSymptom1783025052854 implements MigrationInterface {
  name = 'AddSymptom1783025052854';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."symptom_capturemethod_enum" AS ENUM('wearable', 'self_reported', 'lab', 'imaging')`,
    );
    await queryRunner.query(
      `CREATE TABLE "symptom" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "symptom" character varying NOT NULL, "severity" integer, "notes" text, "effectiveTime" TIMESTAMP WITH TIME ZONE NOT NULL, "source" character varying NOT NULL, "captureMethod" "public"."symptom_capturemethod_enum" NOT NULL, "raw" jsonb NOT NULL, "dedupeKey" character varying NOT NULL, "qualityFlags" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_bbb716ffbdd790342c22620a704" UNIQUE ("dedupeKey"), CONSTRAINT "PK_e6bf8581852864d312308633007" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ef8b050e0aa363607053256387" ON "symptom" ("patientId", "effectiveTime") `,
    );
    await queryRunner.query(
      `ALTER TABLE "symptom" ADD CONSTRAINT "FK_c073c63573159e32527ee1522a5" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "symptom" DROP CONSTRAINT "FK_c073c63573159e32527ee1522a5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ef8b050e0aa363607053256387"`,
    );
    await queryRunner.query(`DROP TABLE "symptom"`);
    await queryRunner.query(`DROP TYPE "public"."symptom_capturemethod_enum"`);
  }
}
