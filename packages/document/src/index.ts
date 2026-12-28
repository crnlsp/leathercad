/**
 * @leathercad/document — the document, its commands and its history.
 *
 * The single owner of mutable state. Tools dispatch commands; components read.
 * See CLAUDE.md invariant 5.
 */

export type {
  Axis,
  DeletePlan,
  PlannedAllowance,
  FlipAxis,
  MirrorDirection,
  DeleteResolution,
  PlannedDependent,
  PieceScope,
  RefusedTransform,
} from './commands.js';
export type { Command, Document, HistoryAction, HistoryLabel, Selection } from './document.js';
export {
  EMPTY_SELECTION,
  command,
  drawnBounds,
  isEmptySelection,
  partSelectionOf,
  selectedFeatureIds,
  selectionOf,
  toggledFeatureIds,
} from './document.js';

export type { HistoryEvent, StoreState } from './store.js';
export { DocumentStore } from './store.js';
export { addSeam, setSeam, removeSeam, removeSeamRefusal } from './seams.js';
export type { Fix } from './fixes.js';
export { fixCommand, fixRefusal, proposeFix } from './fixes.js';

export {
  DEFAULT_DIMENSION_OFFSET_MM,
  DEFAULT_LABEL_SIZE_MM,
  addFeature,
  addFoldLine,
  addHardwareHole,
  addMarkingLine,
  addMeasurement,
  addOverallSize,
  addNewPiece,
  addPart,
  allowanceRefusal,
  addHoleRow,
  addSkiveBand,
  addStitchHoles,
  addAllowance,
  addAllowancePart,
  freshPieceName,
  addCutOut,
  addDrawnStitchLine,
  addStitchLine,
  addTextLabel,
  arcShape,
  circleShape,
  convertToPath,
  convertToPathRefusal,
  deleteFeatures,
  deletePart,
  deleteRefusal,
  duplicatePart,
  isPartVisible,
  foldMirrorRefusal,
  mirrorAcrossFold,
  mirrorAxisFor,
  mirrorFeatures,
  mirrorRefusal,
  pieceScope,
  planDelete,
  takesNothingElse,
  setSource,
  setSourceRefusal,
  setFoldDirection,
  setFoldHardware,
  setFoldNesting,
  setCountedElsewhere,
  setFastener,
  setHardwareType,
  takeHardware,
  setLabelSize,
  setLabelText,
  setMarkingPurpose,
  setPocketRequirement,
  emptyDocument,
  flipFeatures,
  flipRefusal,
  emptyProject,
  pathPart,
  rectShape,
  rectanglePart,
  renameFeature,
  setFeatureLocked,
  setFeatureVisible,
  setPartName,
  setMeasurement,
  setPartVisible,
  setPartQuantity,
  setPartGrain,
  setPartThickness,
  setPartMirroredPair,
  setPageSetup,
  setProjectName,
  setDerivation,
  setShape,
  shapePart,
  refusedTransforms,
  resizeRefusal,
  scaleFeatures,
  scaleRefusal,
  transformFeatures,
  transformRefusal,
  translateFeatures,
} from './commands.js';

export type {
  CopiedFeatures,
  CopiedPieces,
  CopyLoss,
  DrawnPiece,
  FeaturesCopy,
  PasteIds,
  PiecesCopy,
  SeamLoss,
} from './pieces.js';
export {
  copyFeatures,
  copyPieces,
  featureStep,
  importPieces,
  pasteFeatures,
  pastePieces,
  pieceStep,
} from './pieces.js';

export type { HoleFromEdge } from './fromEdge.js';
export {
  distancesFrom,
  edgesToKeepFrom,
  isFromEdge,
  placeFreelyRefusal,
  placeFromEdgeRefusal,
  placeHardwareFreely,
  placeHardwareFromEdge,
  wayAlong,
} from './fromEdge.js';
export {
  addFoldAllowance,
  addFoldAllowanceRefusal,
  removeFoldAllowance,
  removeFoldAllowanceRefusal,
} from './foldAllowance.js';
export {
  fitGusset,
  fitGussetRefusal,
  removeGussetFit,
  removeGussetFitRefusal,
  setSeamGusset,
} from './gussetFit.js';

export type { PathPointEdit } from './pathPoints.js';
export { editPathPoint, pathPointRefusal, pointEditingRefusal } from './pathPoints.js';
export { addGuide, setGuide, deleteGuide } from './guides.js';
export { acceptWarning, unacceptWarning } from './accepted.js';
export {
  arrangeFeatures,
  arrangementRefusal,
  moveFeaturesBy,
  moveRefusal,
  placeFeatures,
  selectionBox,
} from './arrange.js';
export type { ArrangeAxis, ArrangeMode, ArrangementRefusal } from './arrange.js';
