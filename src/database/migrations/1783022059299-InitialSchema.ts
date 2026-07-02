import { MigrationInterface, QueryRunner } from "typeorm";

export class InitialSchema1783022059299 implements MigrationInterface {
    name = 'InitialSchema1783022059299'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`CREATE TABLE "patient_identifier" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "facility" character varying NOT NULL, "mrn" character varying NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a9745dc9a1df60ebe02518d2e8c" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_a1d512fee8341412996232a64d" ON "patient_identifier" ("facility", "mrn") `);
        await queryRunner.query(`CREATE TABLE "patient" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "internalId" character varying NOT NULL, "name" character varying NOT NULL, "dateOfBirth" date, "sex" character varying, "bloodType" character varying, "heightCm" numeric, "weightKg" numeric, "bmi" numeric, "city" character varying, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_1973039f764177a605b14c9660f" UNIQUE ("internalId"), CONSTRAINT "PK_8dfa510bb29ad31ab2139fbfb99" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TYPE "public"."observation_kind_enum" AS ENUM('heart_rate', 'spo2', 'blood_pressure', 'blood_glucose', 'hrv', 'steps', 'sleep', 'respiratory')`);
        await queryRunner.query(`CREATE TYPE "public"."observation_capturemethod_enum" AS ENUM('wearable', 'self_reported', 'lab', 'imaging')`);
        await queryRunner.query(`CREATE TABLE "observation" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "kind" "public"."observation_kind_enum" NOT NULL, "valueNumeric" numeric, "valueSecondary" numeric, "unit" character varying NOT NULL, "effectiveTime" TIMESTAMP WITH TIME ZONE NOT NULL, "source" character varying NOT NULL, "sourceDevice" character varying, "captureMethod" "public"."observation_capturemethod_enum" NOT NULL, "raw" jsonb NOT NULL, "dedupeKey" character varying NOT NULL, "qualityFlags" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_e5919ce990b79ac534d9b8b3abd" UNIQUE ("dedupeKey"), CONSTRAINT "PK_77a736edc631a400b788ce302cb" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_39cb794b0eeec29352134568bd" ON "observation" ("patientId", "kind", "effectiveTime") `);
        await queryRunner.query(`CREATE TYPE "public"."document_finding_findingtype_enum" AS ENUM('measurement', 'finding')`);
        await queryRunner.query(`CREATE TABLE "document_finding" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "documentId" uuid NOT NULL, "patientId" uuid NOT NULL, "findingType" "public"."document_finding_findingtype_enum" NOT NULL, "name" character varying NOT NULL, "valueNumeric" numeric, "unit" character varying, "referenceLow" numeric, "referenceHigh" numeric, "referenceText" character varying, "outOfRange" boolean, "significance" character varying, "text" text, "raw" jsonb NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e29861f04309e5f70055bf5ef14" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_bc01772114ff40d7f4bf40084e" ON "document_finding" ("documentId") `);
        await queryRunner.query(`CREATE TYPE "public"."clinical_document_capturemethod_enum" AS ENUM('wearable', 'self_reported', 'lab', 'imaging')`);
        await queryRunner.query(`CREATE TABLE "clinical_document" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "facility" character varying NOT NULL, "reportType" character varying NOT NULL, "title" character varying, "effectiveTime" TIMESTAMP WITH TIME ZONE NOT NULL, "source" character varying NOT NULL, "captureMethod" "public"."clinical_document_capturemethod_enum" NOT NULL, "mrn" character varying, "raw" jsonb NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_b2d8d3c5973c2b454cd0f50249a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "medication_schedule" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "name" character varying NOT NULL, "dose" character varying, "frequency" character varying, "scheduledTimes" text array NOT NULL DEFAULT '{}', "isPrn" boolean NOT NULL DEFAULT false, "indication" character varying, "prescriber" character varying, "startDate" date, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_fad8438fa0aea3ed46ec3ff27cb" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TYPE "public"."medication_event_capturemethod_enum" AS ENUM('wearable', 'self_reported', 'lab', 'imaging')`);
        await queryRunner.query(`CREATE TABLE "medication_event" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "scheduleId" uuid, "medicationName" character varying NOT NULL, "dose" character varying, "effectiveTime" TIMESTAMP WITH TIME ZONE NOT NULL, "quantity" numeric, "source" character varying NOT NULL, "captureMethod" "public"."medication_event_capturemethod_enum" NOT NULL, "dedupeKey" character varying NOT NULL, "raw" jsonb NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_c0dc62f3b3570ca2c25ace88b89" UNIQUE ("dedupeKey"), CONSTRAINT "PK_1a0c528ca6d6520cdef2a58c269" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "condition" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "icd10" character varying, "name" character varying NOT NULL, "status" character varying, "severity" character varying, "diagnosedDate" date, "managingFacility" character varying, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_f0f824897e3acf880a6e488b632" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "care_team_member" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "name" character varying NOT NULL, "role" character varying, "facility" character varying, "nextAppointment" TIMESTAMP WITH TIME ZONE, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1923c636a6241c6e123ebc123d5" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "allergy" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "substance" character varying NOT NULL, "reaction" character varying, "severity" character varying, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c9cb3ece73ddfde61d2ada768e1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "anomaly" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "patientId" uuid NOT NULL, "category" character varying NOT NULL, "severity" character varying NOT NULL, "priorityScore" numeric NOT NULL, "title" character varying NOT NULL, "description" text, "effectiveTime" TIMESTAMP WITH TIME ZONE, "relatedObservationIds" jsonb, "evidence" jsonb, "raw" jsonb, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_77cff63e8e328eae7769c0b839e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_919c5fe2d7fd0e845d8e5c623f" ON "anomaly" ("patientId") `);
        await queryRunner.query(`ALTER TABLE "patient_identifier" ADD CONSTRAINT "FK_933bf102d92916ab3f97c9878d2" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "observation" ADD CONSTRAINT "FK_12a252651b31de19badfbadd3e2" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "document_finding" ADD CONSTRAINT "FK_bc01772114ff40d7f4bf40084e6" FOREIGN KEY ("documentId") REFERENCES "clinical_document"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "document_finding" ADD CONSTRAINT "FK_cf99bfcbb159dbc7c47d67d4e57" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "clinical_document" ADD CONSTRAINT "FK_808b8c8b046cd568722a210ebd9" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "medication_schedule" ADD CONSTRAINT "FK_0816953314f424467227abf344d" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "medication_event" ADD CONSTRAINT "FK_d9b1c819afd3052e5de15e47a23" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "medication_event" ADD CONSTRAINT "FK_086f056f39f7ebe06643f2bea6a" FOREIGN KEY ("scheduleId") REFERENCES "medication_schedule"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "condition" ADD CONSTRAINT "FK_fddfa2d6b4657115758be84620f" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "care_team_member" ADD CONSTRAINT "FK_0cab7f337fb47d98e6b70d43331" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "allergy" ADD CONSTRAINT "FK_bc3502f7acc8a5575b7185429fa" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "anomaly" ADD CONSTRAINT "FK_919c5fe2d7fd0e845d8e5c623f4" FOREIGN KEY ("patientId") REFERENCES "patient"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "anomaly" DROP CONSTRAINT "FK_919c5fe2d7fd0e845d8e5c623f4"`);
        await queryRunner.query(`ALTER TABLE "allergy" DROP CONSTRAINT "FK_bc3502f7acc8a5575b7185429fa"`);
        await queryRunner.query(`ALTER TABLE "care_team_member" DROP CONSTRAINT "FK_0cab7f337fb47d98e6b70d43331"`);
        await queryRunner.query(`ALTER TABLE "condition" DROP CONSTRAINT "FK_fddfa2d6b4657115758be84620f"`);
        await queryRunner.query(`ALTER TABLE "medication_event" DROP CONSTRAINT "FK_086f056f39f7ebe06643f2bea6a"`);
        await queryRunner.query(`ALTER TABLE "medication_event" DROP CONSTRAINT "FK_d9b1c819afd3052e5de15e47a23"`);
        await queryRunner.query(`ALTER TABLE "medication_schedule" DROP CONSTRAINT "FK_0816953314f424467227abf344d"`);
        await queryRunner.query(`ALTER TABLE "clinical_document" DROP CONSTRAINT "FK_808b8c8b046cd568722a210ebd9"`);
        await queryRunner.query(`ALTER TABLE "document_finding" DROP CONSTRAINT "FK_cf99bfcbb159dbc7c47d67d4e57"`);
        await queryRunner.query(`ALTER TABLE "document_finding" DROP CONSTRAINT "FK_bc01772114ff40d7f4bf40084e6"`);
        await queryRunner.query(`ALTER TABLE "observation" DROP CONSTRAINT "FK_12a252651b31de19badfbadd3e2"`);
        await queryRunner.query(`ALTER TABLE "patient_identifier" DROP CONSTRAINT "FK_933bf102d92916ab3f97c9878d2"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_919c5fe2d7fd0e845d8e5c623f"`);
        await queryRunner.query(`DROP TABLE "anomaly"`);
        await queryRunner.query(`DROP TABLE "allergy"`);
        await queryRunner.query(`DROP TABLE "care_team_member"`);
        await queryRunner.query(`DROP TABLE "condition"`);
        await queryRunner.query(`DROP TABLE "medication_event"`);
        await queryRunner.query(`DROP TYPE "public"."medication_event_capturemethod_enum"`);
        await queryRunner.query(`DROP TABLE "medication_schedule"`);
        await queryRunner.query(`DROP TABLE "clinical_document"`);
        await queryRunner.query(`DROP TYPE "public"."clinical_document_capturemethod_enum"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_bc01772114ff40d7f4bf40084e"`);
        await queryRunner.query(`DROP TABLE "document_finding"`);
        await queryRunner.query(`DROP TYPE "public"."document_finding_findingtype_enum"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_39cb794b0eeec29352134568bd"`);
        await queryRunner.query(`DROP TABLE "observation"`);
        await queryRunner.query(`DROP TYPE "public"."observation_capturemethod_enum"`);
        await queryRunner.query(`DROP TYPE "public"."observation_kind_enum"`);
        await queryRunner.query(`DROP TABLE "patient"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a1d512fee8341412996232a64d"`);
        await queryRunner.query(`DROP TABLE "patient_identifier"`);
    }

}
