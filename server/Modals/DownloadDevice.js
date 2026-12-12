import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, index: true },
  deviceId: { type: String, required: true, unique: true },
  tokenHash: { type: String, required: true, select: false },
  name: { type: String, required: true, maxlength: 80 },
  type: { type: String, enum: ['mobile', 'tablet', 'desktop', 'unknown'], default: 'unknown' },
  browser: { type: String, maxlength: 80, default: 'Unknown browser' },
  operatingSystem: { type: String, maxlength: 80, default: 'Unknown' },
  slot: { type: Number, required: true, min: 0 },
  registeredAt: { type: Date, default: Date.now },
  lastUsedAt: { type: Date, default: Date.now },
  revokedAt: { type: Date, default: null },
}, { timestamps: true });

// The slot index makes device-cap enforcement safe when registrations race.
schema.index({ userId: 1, slot: 1 }, {
  unique: true,
  partialFilterExpression: { revokedAt: null },
  name: 'active_download_device_slot_unique',
});
schema.index({ userId: 1, revokedAt: 1, registeredAt: 1 });

export default mongoose.model('downloaddevice', schema);
