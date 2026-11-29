import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    college: { type: String, default: '' },
    timezone: { type: String, default: 'Asia/Kolkata' },
    // Learned preferences the AI uses as grounding context.
    preferences: {
      studyWindows: {
        type: [{ _id: false, start: String, end: String }],
        default: () => [
          { start: '19:00', end: '23:00' },
          { start: '06:00', end: '08:00' },
        ],
      },
      classHours: { start: { type: String, default: '09:00' }, end: { type: String, default: '16:30' } },
      defaultReminderLeadMinutes: { type: Number, default: 60 },
    },
    google: {
      refreshToken: { type: String, default: '' },
      calendarId: { type: String, default: 'primary' },
      connectedAt: Date,
    },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
