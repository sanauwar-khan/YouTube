function getPreviewTargetTime(clientX, rectLeft, rectWidth, duration) {
  if (![clientX, rectLeft, rectWidth, duration].every(Number.isFinite) || rectWidth <= 0 || duration <= 0) {
    return null;
  }
  const position = Math.max(0, Math.min(1, (clientX - rectLeft) / rectWidth));
  return position * duration;
}

module.exports = { getPreviewTargetTime };
