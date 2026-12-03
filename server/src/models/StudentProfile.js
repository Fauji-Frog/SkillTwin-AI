const mongoose = require('mongoose');
const { computeTotalExperienceMonths } = require('../services/eligibilityService');

const experienceItemSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Experience title is required'],
      trim: true
    },
    organization: {
      type: String,
      trim: true,
      default: ''
    },
    type: {
      type: String,
      enum: ['job', 'internship', 'freelance', 'project'],
      default: 'job'
    },
    startDate: {
      type: Date,
      required: [true, 'Start date is required']
    },
    endDate: {
      type: Date,
      default: null
    },
    isCurrent: {
      type: Boolean,
      default: false
    },
    description: {
      type: String,
      trim: true,
      default: ''
    }
  },
  { _id: true }
);

const studentProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true
    },
    studentId: {
      type: String,
      trim: true,
      default: ''
    },
    department: {
      type: String,
      default: ''
    },
    batch: {
      type: String,
      default: ''
    },
    section: {
      type: String,
      default: ''
    },
    careerInterests: {
      type: [String],
      default: []
    },
    major: {
      type: String,
      trim: true,
      default: ''
    },
    degreeLevel: {
      type: String,
      enum: ['Diploma', 'Bachelor', 'Master', 'PhD', ''],
      default: ''
    },
    degreeProgram: {
      type: String,
      trim: true,
      default: ''
    },
    experience: {
      type: [experienceItemSchema],
      default: []
    }
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true }
  }
);

studentProfileSchema.virtual('totalExperienceMonths').get(function () {
  return computeTotalExperienceMonths(this.experience || []);
});

module.exports = mongoose.models.StudentProfile || mongoose.model('StudentProfile', studentProfileSchema);
