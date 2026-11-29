import mongoose from 'mongoose';

/**
 * Every utterance that reaches the AI, with what the model made of it.
 * Doubles as the short conversation memory handed back to Gemini and as an
 * audit trail when an extraction goes wrong.
 */
const interactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    transcript: { type: String, required: true },
    channel: { type: String, enum: ['voice', 'text'], default: 'voice' },
    intent: { type: String, default: 'unknown', index: true },
    confidence: { type: Number, default: 0 },
    reply: { type: String, default: '' },
    plan: { type: mongoose.Schema.Types.Mixed },
    appliedTaskIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Task' }],
    status: {
      type: String,
      enum: ['pending_confirmation', 'applied', 'discarded', 'answered', 'failed'],
      default: 'pending_confirmation',
      index: true,
    },
    latencyMs: Number,
    error: String,
  },
  { timestamps: true }
);

export const Interaction = mongoose.model('Interaction', interactionSchema);
