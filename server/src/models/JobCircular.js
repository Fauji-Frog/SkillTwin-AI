const mongoose = require('mongoose');

const jobCircularSchema = new mongoose.Schema(
  {
    studentProfileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StudentProfile',
      required: true
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    company: {
      type: String,
      trim: true,
      default: 'Target Company'
    },
    rawText: {
      type: String,
      required: true
    },
    status: {
      type: String,
      enum: ['pending', 'analyzed'],
      default: 'pending'
    },
    profileRequirements: {
      allowedMajors: {
        type: [String],
        default: []
      },
      minDegreeLevel: {
        type: String,
        enum: ['Diploma', 'Bachelor', 'Master', 'PhD', null],
        default: null
      },
      minExperienceYears: {
        type: Number,
        default: null
      },
      sourceText: {
        major: { type: String, default: '' },
        degree: { type: String, default: '' },
        experience: { type: String, default: '' }
      }
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.models.JobCircular || mongoose.model('JobCircular', jobCircularSchema);
