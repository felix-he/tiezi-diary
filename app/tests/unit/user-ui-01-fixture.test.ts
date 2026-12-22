import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  APP_ERROR_CODE_LIST,
  type PhotoAsset,
  type TrainingEntry,
} from "@/contracts";
import {
  E14_DIARY_DRAFT,
  E14_DIARY_VM,
  E14_HOME_VM,
  E14_SHARE_CARD_FILE_VM,
  E14_SHARE_CARD_LETTER_VM,
  E14_TIMELINE_VM,
  E14_TRAINING_ENTRY,
  PHOTO_ASSETS,
  PHOTO_ASSET_SOURCE_MAP,
  USER_UI_01_FIXTURE,
} from "@/fixtures";

const TRAINING_ENTRY_FIELDS: readonly (keyof TrainingEntry)[] = [
  "id",
  "userId",
  "occurredAt",
  "timezone",
  "dateCN",
  "dateDisplay",
  "monthKey",
  "monthLabel",
  "monthEn",
  "sequenceNumber",
  "streakDays",
  "streakLabel",
  "isToday",
  "status",
  "title",
  "summary",
  "bodyParagraphs",
  "movement",
  "weightKg",
  "weightUserSet",
  "sets",
  "reps",
  "setScheme",
  "volumeKg",
  "durationMinutes",
  "coachNote",
  "shareQuote",
  "photoIds",
  "recognitionId",
  "diaryRevision",
  "createdAt",
  "updatedAt",
  "syncState",
  "clientRequestId",
];

describe("USER-UI-01 canonical fixture", () => {
  it("keeps TrainingEntry and representative view fields complete", () => {
    expect(Object.keys(E14_TRAINING_ENTRY).sort()).toEqual(
      [...TRAINING_ENTRY_FIELDS].sort()
    );
    expect(Object.keys(E14_HOME_VM).sort()).toEqual(
      [
        "dateCN",
        "dateDisplay",
        "sequenceNumber",
        "trainingStreak",
        "latestEntrySummary",
        "todayEntryStatus",
      ].sort()
    );
    expect(Object.keys(E14_DIARY_VM).sort()).toEqual(
      ["entry", "visibleParagraphs", "photos", "coachNote", "editEnabled", "saveState"].sort()
    );
    expect(Object.keys(E14_TIMELINE_VM).sort()).toEqual(["groups"]);
    expect(E14_TIMELINE_VM.groups.flatMap((group) => group.entries)).toHaveLength(5);
    expect(Object.keys(E14_SHARE_CARD_LETTER_VM).sort()).toEqual(
      [
        "entryId",
        "entryRevision",
        "template",
        "entryDateCN",
        "entryDateDisplay",
        "sequenceNumber",
        "mainPhoto",
        "smallPhotos",
        "quote",
        "quoteLines",
        "statsRows",
        "inlineStatsText",
        "footerLeft",
        "footerRight",
      ].sort()
    );
  });

  it("freezes every canonical fixture object", () => {
    expect(Object.isFrozen(E14_TRAINING_ENTRY)).toBe(true);
    expect(Object.isFrozen(E14_TRAINING_ENTRY.bodyParagraphs)).toBe(true);
    expect(Object.isFrozen(E14_DIARY_DRAFT)).toBe(true);
    expect(Object.isFrozen(PHOTO_ASSETS)).toBe(true);
    expect(Object.isFrozen(PHOTO_ASSETS[0])).toBe(true);
    expect(Object.isFrozen(E14_HOME_VM)).toBe(true);
    expect(Object.isFrozen(E14_DIARY_VM)).toBe(true);
    expect(Object.isFrozen(E14_TIMELINE_VM.groups[0].entries[0])).toBe(true);
    expect(Object.isFrozen(E14_SHARE_CARD_LETTER_VM.statsRows)).toBe(true);
    expect(Object.isFrozen(USER_UI_01_FIXTURE)).toBe(true);
  });

  it("does not drift from the frozen date and training numbers", () => {
    expect({
      occurredAt: E14_TRAINING_ENTRY.occurredAt,
      createdAt: E14_TRAINING_ENTRY.createdAt,
      updatedAt: E14_TRAINING_ENTRY.updatedAt,
      dateCN: E14_TRAINING_ENTRY.dateCN,
      dateDisplay: E14_TRAINING_ENTRY.dateDisplay,
      movement: E14_TRAINING_ENTRY.movement,
      weightKg: E14_TRAINING_ENTRY.weightKg,
      sets: E14_TRAINING_ENTRY.sets,
      reps: E14_TRAINING_ENTRY.reps,
      setScheme: E14_TRAINING_ENTRY.setScheme,
      volumeKg: E14_TRAINING_ENTRY.volumeKg,
      durationMinutes: E14_TRAINING_ENTRY.durationMinutes,
      penStyle: E14_DIARY_DRAFT.penStyle,
    }).toEqual({
      occurredAt: "2026-11-13T21:41:00+08:00",
      createdAt: "2026-11-13T21:41:00+08:00",
      updatedAt: "2026-11-13T21:41:00+08:00",
      dateCN: "十一月十三日",
      dateDisplay: "11月13日 · 周四",
      movement: "杠铃深蹲",
      weightKg: 60,
      sets: 5,
      reps: 5,
      setScheme: "5 组 × 5 次",
      volumeKg: 4120,
      durationMinutes: 52,
      penStyle: "gentle",
    });
    expect(E14_SHARE_CARD_FILE_VM.statsRows.map((row) => row.value)).toEqual([
      "杠铃深蹲",
      "60 公斤",
      "5 组 × 5 次",
      "4,120 kg",
      "52 分钟",
    ]);
  });

  it("keeps letter and file templates on the same facts", () => {
    expect(E14_SHARE_CARD_LETTER_VM.template).toBe("letter");
    expect(E14_SHARE_CARD_FILE_VM.template).toBe("file");
    expect(E14_SHARE_CARD_LETTER_VM.entryId).toBe(E14_SHARE_CARD_FILE_VM.entryId);
    expect(E14_SHARE_CARD_LETTER_VM.entryRevision).toBe(
      E14_SHARE_CARD_FILE_VM.entryRevision
    );
    expect(E14_SHARE_CARD_LETTER_VM.quote).toBe(E14_SHARE_CARD_FILE_VM.quote);
    expect(E14_SHARE_CARD_LETTER_VM.quoteLines).toBe(
      E14_SHARE_CARD_FILE_VM.quoteLines
    );
    expect(E14_SHARE_CARD_LETTER_VM.statsRows).toBe(
      E14_SHARE_CARD_FILE_VM.statsRows
    );
    expect(E14_SHARE_CARD_LETTER_VM.mainPhoto).toBe(
      E14_SHARE_CARD_FILE_VM.mainPhoto
    );
    expect(E14_SHARE_CARD_LETTER_VM.smallPhotos).toEqual(
      E14_SHARE_CARD_FILE_VM.smallPhotos
    );

    const { template: _letterTemplate, ...letterFacts } =
      E14_SHARE_CARD_LETTER_VM;
    const { template: _fileTemplate, ...fileFacts } = E14_SHARE_CARD_FILE_VM;
    expect(letterFacts).toEqual(fileFacts);
  });

  it("points every photo fixture to an existing source asset", () => {
    expect(PHOTO_ASSET_SOURCE_MAP).toHaveLength(PHOTO_ASSETS.length);
    const mappedIds = new Set(PHOTO_ASSET_SOURCE_MAP.map((item) => item.photoId));

    for (const asset of PHOTO_ASSETS as readonly PhotoAsset[]) {
      expect(mappedIds.has(asset.id)).toBe(true);
      for (const url of [asset.originalUrl, asset.previewUrl, asset.thumbnailUrl]) {
        expect(url).toBeTypeOf("string");
        expect(url.length).toBeGreaterThan(0);
      }

      const mapping = PHOTO_ASSET_SOURCE_MAP.find((item) => item.photoId === asset.id);
      expect(mapping).toBeDefined();
      expect(existsSync(resolve(process.cwd(), mapping!.sourceFile))).toBe(true);
      expect(decodeURIComponent(asset.previewUrl)).toContain(
        basename(mapping!.sourceFile)
      );
      expect(asset.checksum).toBe(mapping!.sha256);
    }
  });

  it("freezes the shared error code contract", () => {
    expect(APP_ERROR_CODE_LIST).toContain("AI_DIARY_FAILED");
    expect(APP_ERROR_CODE_LIST).toContain("SHARE_CANCELLED");
  });
});
