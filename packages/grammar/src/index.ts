export { migrateCoursePresetDesign, READING_PALETTES } from "./course-reading-palettes";
export {
	COURSE_PRESET_IDS,
	type CoursePresetId,
	resolveCoursePresetId,
} from "./course-theme-ids";
export {
	type DeckDesign,
	getDeckPreset,
	normalizeDeckDesign,
	resolveDeckDesign,
} from "./deck-design.ts";
export type { CastMember, DialogueCast, DialogueSpeakerWarning } from "./dialogue-cast.ts";
export {
	formatDialogueWarning,
	isAvatarNone,
	normalizeDialogueCast,
	resolveDialogueSpeakers,
} from "./dialogue-cast.ts";
export type {
	DesignSettingWarning,
	FontEntry,
	FontFaceRequest,
	TypographyWarning,
} from "./font-catalog.ts";
export {
	CLEAR_FONT_WEIGHTS,
	collectTypographyFontFaces,
	createTypography,
	DEFAULT_TYPOGRAPHY,
	FONT_LIST,
	findFontEntry,
	fontFamilyListToCss,
	getDesignSettingWarnings,
	getFontEntry,
	getFontSelectData,
	getTypographyWarnings,
	mergeTypography,
	normalizeFontFamilyList,
	normalizeTypography,
	resolveHeadingTypography,
	typographyToCssVariables,
} from "./font-catalog.ts";
export type { FrontmatterResult } from "./frontmatter.ts";
export {
	findFrontmatterEndOffset,
	findFrontmatterRange,
	parseFrontmatter,
	serializeFrontmatter,
} from "./frontmatter.ts";
export {
	findLineEnding,
	normalizeLineEndings,
	normalizeYamlLineEndings,
	preserveLineEndings,
} from "./line-endings.ts";
export {
	compileVisibleExpression,
	parseLogicConditionExpression,
	parseLogicScalarValue,
} from "./logic-condition.ts";
export {
	ignoredLessonLayout,
	type LayoutSelectorKey,
	NAV_ARCHETYPES,
	navArchetypeToLayoutClass,
	resolveDesignNavArchetype,
	toNavArchetype,
} from "./nav-archetype-layout.ts";
export type { NavToggleValues } from "./nav-archetype-presets.ts";
export { getNavPreset } from "./nav-archetype-presets.ts";
export type * from "./operations/contract.ts";
export {
	applyKeyboardNavFloor,
	getPageFocusDefault,
	getPageNavArchetype,
	inferNavStyleFromToggles,
	mergePageNavToggles,
	pageHasNavOverrides,
} from "./page-nav-overrides.ts";
export { type LessonPage, partitionLessonPages } from "./pages.ts";
export {
	canonicalComponentDefaults,
	toModelParameter,
	toSourceParameter,
} from "./parameter-metadata.ts";
export {
	assertCoursePracticeAdmission,
	CoursePracticeAdmissionError,
	courseGlossaryDiagnostics,
	type PracticeSourceDiagnostic,
	practiceAdmissionDiagnostics,
	readCourseGlossary,
} from "./practice-admission.ts";
export {
	practiceDiagnosticMessage,
	writeDistractorsDiagnosticMessage,
} from "./practice-diagnostics.ts";
export {
	type BlockSpan,
	type ContainerSourceRange,
	HighlightContentError,
	type LessonReadError,
	LessonRuntimeError,
	lessonBlockAtLine,
	lessonDisplayBlocks,
	lessonPageBodyBlocks,
	lessonSourceText,
	type ParseWarning,
	type ReadLessonOptions,
	type ReadLessonResult,
	RetrievalSheetContentError,
	readHighlightContent,
	readLesson,
	readRetrievalSheetContent,
	readSelfCheckContent,
	readWriteDistractorsContent,
	refuseUnavailableLessonRuntime,
	SelfCheckContentError,
	WriteDistractorsContentError,
	withLessonIds,
} from "./read-lesson.ts";
export { ruleTargetDiagnostics } from "./rule-target-diagnostics.ts";
export type { SourceEdit } from "./source-edit.ts";
export {
	applyEdits,
	SourceEditError,
	setFrontmatterPath,
	setYamlPath,
} from "./source-edit.ts";
export {
	HIDDEN_BLOCK_TYPES,
	isCoreBlockType,
	RETIRED_BLOCK_TYPES,
} from "./supported-blocks.ts";
export type {
	DesignVariants,
	FontDisplay,
	FontRoleTypography,
	FontStyle,
	FontWeight,
	GrammarFrontmatter,
	HeadingTypography,
	ImageEffectsMap,
	ImagePerceptualMetadata,
	NavArchetype,
	PronunciationConfig,
	PronunciationLexeme,
	TypographyVariants,
} from "./types.ts";
export {
	escapeHtml,
	isSafeCaptionTrackUrl,
	isSafeEmbedUrl,
	isSafeMediaUrl,
	isSafeUrl,
} from "./utils.ts";
export { lineColumn } from "./v4/lex/index.ts";
export {
	type CourseDiagnostic,
	type CourseGlossary,
	type CourseLesson,
	validateCourse,
} from "./v4/schema.ts";
export { type SettingWithoutEffect, settingsWithoutEffect } from "./v4/settings-without-effect.ts";
export {
	createTransientIdAllocator,
	type LessonIdAllocator,
	type LessonNodeRecord,
} from "./v4/to-blocks.ts";
export type { AnalysisDiagnosticCode, MessageRef } from "./v4/tree/types.ts";
export {
	clearRegisteredSchemas,
	getSchemaForBlockType,
	registerSchema,
} from "./validation/schema-registry.ts";
export { validate } from "./validation/validate.ts";
export type {
	BlockSchema,
	SchemaAttribute,
	ValidationConfig,
	ValidationContext,
	ValidationError,
	ValidationResult,
	ValidationSeverity,
	ValidationStrictness,
} from "./validation/validation-types.ts";
