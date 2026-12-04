const mongoose = require('mongoose');
const { computeTotalExperienceMonths } = require('../utils/experienceUtils');

const experienceEntrySchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    organization: {
      type: String,
      trim: true,
      maxlength: 120,
      default: ''
    },
    type: {
      type: String,
      enum: ['job', 'internship', 'freelance', 'project'],
      default: 'project'
    },
    startDate: {
      type: Date,
      required: true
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
      maxlength: 500,
      default: ''
    }
  },
  { _id: true }
);

const projectEntrySchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120
    },
    description: {
      type: String,
      trim: true,
      maxlength: 800,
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
      maxlength: 120,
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
      maxlength: 160,
      default: ''
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 1500,
      default: ''
    },
    projects: {
      type: [projectEntrySchema],
      default: []
    },
    experience: {
      type: [experienceEntrySchema],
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
  return computeTotalExperienceMonths(this.experience);
});

module.exports = mongoose.models.StudentProfile || mongoose.model('StudentProfile', studentProfileSchema);
