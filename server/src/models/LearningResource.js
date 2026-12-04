const mongoose = require('mongoose');

const learningResourceSchema = new mongoose.Schema(
  {
    skillName: {
      type: String,
      required: true,
      trim: true
    },
    level: {
      type: String,
      enum: ['Beginner', 'Intermediate', 'Advanced'],
      default: 'Beginner'
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    url: {
      type: String,
      required: true,
      trim: true
    },
    type: {
      type: String,
      default: 'documentation',
      trim: true
    },
    description: {
      type: String,
      default: '',
      trim: true
    },
    practiceTask: {
      type: String,
      default: '',
      trim: true
    },
    isActive: {
      type: Boolean,
      default: true
    }
  },
  { timestamps: true }
);

learningResourceSchema.index({ skillName: 1, title: 1 }, { unique: true });

module.exports =
  mongoose.models.LearningResource || mongoose.model('LearningResource', learningResourceSchema);
