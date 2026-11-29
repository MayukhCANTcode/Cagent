/**
 * Demo data: one student, a realistic week of an engineering undergrad.
 * Run with `npm run seed`. Safe to re-run — it replaces the demo student.
 */
import { connectDb } from '../db.js';
import { User } from '../models/User.js';
import { Task } from '../models/Task.js';
import { nowIn } from '../ai/temporal.js';
import mongoose from 'mongoose';

const EMAIL = 'demo@campusbuddy.app';

async function run() {
  await connectDb();
  const now = nowIn('Asia/Kolkata');

  await User.deleteOne({ email: EMAIL });
  const user = await User.create({
    name: 'Aarav Mehta',
    email: EMAIL,
    college: 'Scaler School of Technology',
    timezone: 'Asia/Kolkata',
  });
  await Task.deleteMany({ user: user._id });

  const at = (days, hour, minute = 0) =>
    now.plus({ days }).set({ hour, minute, second: 0, millisecond: 0 }).toJSDate();

  const seed = [
    { title: 'Submit DBMS assignment', category: 'assignment', course: 'DBMS', kind: 'deadline', dueAt: at(2, 23, 59), priority: 'high', estimatedMinutes: 120 },
    { title: 'OS internal exam', category: 'exam', course: 'Operating Systems', kind: 'event', startAt: at(5, 9), endAt: at(5, 11), priority: 'critical', estimatedMinutes: 120 },
    { title: 'Computer Networks internal exam', category: 'exam', course: 'Computer Networks', kind: 'event', startAt: at(8, 9), endAt: at(8, 11), priority: 'critical', estimatedMinutes: 120 },
    { title: 'Placement aptitude test', category: 'placement', kind: 'event', startAt: at(1, 10), endAt: at(1, 11, 30), priority: 'critical', location: 'Seminar hall 2' },
    { title: 'Mini project review 2', category: 'project', kind: 'event', startAt: at(4, 14), endAt: at(4, 15), priority: 'high' },
    { title: 'Robotics club meeting', category: 'club', kind: 'event', startAt: at(0, 17), endAt: at(0, 18), priority: 'low' },
    { title: 'Buy a lab record book', category: 'personal', kind: 'todo', dueAt: at(0, 20), priority: 'low', estimatedMinutes: 20 },
    { title: 'Submit internship application', category: 'placement', kind: 'deadline', dueAt: at(-1, 23, 59), priority: 'critical' },
  ];

  await Task.insertMany(
    seed.map((t) => ({
      ...t,
      user: user._id,
      source: { channel: 'manual', confidence: 1 },
      reminders: [
        {
          at: new Date((t.startAt || t.dueAt).getTime() - 60 * 60000),
          label: '1 hour(s) before',
          sent: false,
        },
      ].filter((r) => r.at > new Date()),
    }))
  );

  console.log(`Seeded ${seed.length} items for ${user.email}`);
  await mongoose.disconnect();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
