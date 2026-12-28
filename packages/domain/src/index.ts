export {
  PAPER_SIZES,
  PAPER_NAMES,
  ORIENTATIONS,
  type Orientation,
  type PaperName,
  type PaperSize,
} from './paper.js';
/**
 * @leathercad/domain — leathercraft meaning on top of pure geometry.
 *
 * A path here is a *cut contour* or a *stitch line*, not a black stroke, and
 * that difference is the product. See docs/domain-model.md.
 *
 * Imports only core and geometry. Knows nothing about rendering, interaction
 * or file formats.
 */

export type { LayerRole } from './layerRole.js';
export { LAYER_ROLES, isCutting } from './layerRole.js';

export type {
  AcceptedWarning,
  AppliedFoldAllowance,
  Cause,
  CutContour,
  Feature,
  FeatureBase,
  FeatureId,
  Seam,
  SeamAnchor,
  SeamGusset,
  SeamId,
  SeamMarks,
  SeamSide,
  FeatureKind,
  Fastener,
  FoldHardware,
  FoldLine,
  FoldNesting,
  GussetJoint,
  GeometrySource,
  Guide,
  HardwareHole,
  HoleRow,
  MarkingLine,
  Derivation,
  MeasureKind,
  AnchorRef,
  ExtentRef,
  MeasureRef,
  MeasureSource,
  Measurement,
  MirrorAxis,
  ParametricShape,
  Run,
  Part,
  PartId,
  PocketContent,
  PocketRequirement,
  Project,
  ProjectSettings,
  StitchLine,
  TextLabel,
  TextSource,
  FeatureSource,
  Tooth,
} from './feature.js';
export {
  DEFAULT_SETTINGS,
  eachFeature,
  findFeature,
  isHolesAlongALine,
  keepsItsSize,
  roleOf,
} from './feature.js';
export type { GuideSide } from './guides.js';
export {
  guideCrossing,
  guidePlaceAxes,
  guideSides,
  guideThrough,
  parallelGuide,
  projectToGuide,
} from './guides.js';

export type { ResolvedFeature, ResolvedPart, ResolvedProject } from './evaluate.js';
export { evaluate, evaluationErrors, pathForShape, resolvedFeatures } from './evaluate.js';
export type { DimensionLineSizes, DraftedDimensionLine } from './dimensionLine.js';
export { draftDimensionLine } from './dimensionLine.js';

export { motionBetween, transformShape, transformTextSource } from './transformShape.js';

export type { EdgeClearance } from './validate.js';
export {
  edgeClearance,
  MIN_HOLE_EDGE_CLEARANCE_MM,
  MIN_HOLES_IN_A_SET,
  SPACING_DEVIATION_FRACTION,
  SPACING_UNEVEN_FRACTION,
  validate,
} from './validate.js';
export { diagnose } from './diagnose.js';
export { acceptance, condensed, withAccepted } from './accepted.js';
export type { AlignmentMark } from './alignmentMarks.js';
export { alignmentMarks } from './alignmentMarks.js';
export {
  gussetReading,
  seamVerdict,
  SEAM_DRIFT_LIMIT_MM,
  seamChangeRefusal,
  resolveSeam,
  seamRefusal,
  seamStructureProblems,
} from './seams.js';
export {
  badgesOf,
  countBySeverity,
  worstOf,
  type Badge,
  type Badges,
  type SeverityCounts,
} from './badges.js';
export { diagnosticTarget, MIN_FRAME_MM, type DiagnosticTarget } from './diagnosticTarget.js';
export { exportReadiness, type ExportReadiness, type OmittedFeature } from './exportReadiness.js';
export { overlappingParts } from './overlappingParts.js';
export { turnedOver } from './mirroredPair.js';
export type { GrainMark } from './grain.js';
export { grainMark } from './grain.js';
export { skiveHatch } from './skiveBand.js';
export type { FoldAllowance } from './foldAllowance.js';
export { foldAllowance } from './foldAllowance.js';
export type { OpenedOutline } from './foldOpening.js';
export {
  asDrawn,
  drawnBeyond,
  isOpened,
  openingLine,
  openingMm,
  outlineOpenedAt,
} from './foldOpening.js';
export { projectAsDrawn, unfitted } from './projectAsDrawn.js';
export type { GussetReading } from './gusset.js';
export { gussetSetOutMm } from './gusset.js';
export type { FittedSeam } from './gussetFit.js';
export { drawnBeyondFit, fitsIn, gussetSide, isFitted } from './gussetFit.js';
export {
  THREAD_ROUND_MM,
  THREAD_STITCH_FACTOR,
  productionSummary,
  type HardwareLine,
  type ProductionPiece,
  type ProductionSummary,
} from './productionSummary.js';

export type { CornerSite } from './anchors.js';
export { anchorsOf, cornerDistances, cornerSites, cornersThroughEdit } from './anchors.js';

export type { Material } from './material.js';
export { distanceToEdge, isOnMaterial, materialOf, openingsOf, punchedBy } from './material.js';

export type {
  AlongFrom,
  CutEdge,
  EdgeBeside,
  EdgePlacementRefusal,
  FromEdge,
  StraightEdge,
} from './edgePlacement.js';
export {
  measureFromEdge,
  measureOnEdge,
  moveOnEdge,
  nearestEdge,
  placeFromEdge,
  straightEdges,
} from './edgePlacement.js';

export type { PunchedFeature } from './hardware.js';
export {
  fastenerCovers,
  foldOriginals,
  foldRings,
  hardwareOriginals,
  hardwareWidths,
  isHardwareName,
  isHardwareWidth,
  isPunched,
  punchRadius,
  withOwnHardware,
  withoutHardware,
} from './hardware.js';
export { creasesBeside, leatherAlongFold } from './leatherAlongFold.js';
export { pieceSize, type PieceSize } from './pieceSize.js';

export type { EndOffsets } from './openRunOffsets.js';
export { endOffsetsClearOfTheEdge } from './openRunOffsets.js';

export {
  dependentsOf,
  seamsDependingOn,
  crossPartRefusal,
  derivationRefusal,
  enclosesArea,
  followRefusal,
  graphProblems,
  referencesOf,
} from './graph.js';

export { additionRefusal, hasOuterContour, partStructureProblems } from './partStructure.js';
export type { FeatureNode } from './featureTree.js';
export { featureTree } from './featureTree.js';
export { lockRefusal, lockedAmong } from './lock.js';

export type {
  CodeInfo,
  CompatibilityRule,
  Diagnostic,
  DrawnContour,
  FoldAllowanceObstacle,
  GussetFitObstacle,
  GussetReadingObstacle,
  InvariantId,
  ParameterName,
  Problem,
  ProblemCategory,
  ProblemCode,
  ProblemFacts,
  PlacedThing,
  ProblemLocation,
  Severity,
} from './problems/index.js';
export { PROBLEM_CODES, problem, problemKey, sameProblem, subjectOf } from './problems/index.js';

export type { RunReport, StitchHole, StitchHoles } from './stitch.js';
export { MIN_PITCH_MM, distributeHoles, splitAtCorners } from './stitch.js';
export type { IronStyle } from './tooth.js';
export { IRON_STYLES, toothOfStyle, toothOutline } from './tooth.js';

export { checkProjectSize } from './resourceSize.js';

export {
  ID1_CARD,
  contentSize,
  fitsAcross,
  pocketOpening,
  pocketSize,
  type PocketSize,
} from './pocket.js';
