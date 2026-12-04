import api from './client';
import { USE_ELIGIBILITY_MOCKS, mockEligibilityHandlers } from '../mocks/eligibilityMock';

function isMockEnabled() {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mock') === '0') return false;
    if (params.get('mock') === '1') return true;
  }
  return USE_ELIGIBILITY_MOCKS;
}

export const eligibilityApi = {
  isMockMode: isMockEnabled,

  getProfile() {
    return isMockEnabled() ? mockEligibilityHandlers.getProfile() : api.get('/profile');
  },

  updateProfile(payload) {
    return isMockEnabled() ? mockEligibilityHandlers.updateProfile(payload) : api.put('/profile', payload);
  },

  addExperience(payload) {
    return isMockEnabled()
      ? mockEligibilityHandlers.addExperience(payload)
      : api.post('/profile/experience', payload);
  },

  updateExperience(expId, payload) {
    return isMockEnabled()
      ? mockEligibilityHandlers.updateExperience(expId, payload)
      : api.put(`/profile/experience/${expId}`, payload);
  },

  deleteExperience(expId) {
    return isMockEnabled()
      ? mockEligibilityHandlers.deleteExperience(expId)
      : api.delete(`/profile/experience/${expId}`);
  },

  getCirculars() {
    return isMockEnabled() ? mockEligibilityHandlers.getCirculars() : api.get('/job-circulars');
  },

  getCircularById(id) {
    return isMockEnabled() ? mockEligibilityHandlers.getCircularById(id) : api.get(`/job-circulars/${id}`);
  },

  submitCircular(payloadOrFormData, isMultipart = false) {
    if (isMockEnabled()) {
      return mockEligibilityHandlers.submitCircular(payloadOrFormData);
    }
    return isMultipart
      ? api.post('/job-circulars', payloadOrFormData, { headers: { 'Content-Type': 'multipart/form-data' } })
      : api.post('/job-circulars', payloadOrFormData);
  },

  updateProfileRequirements(circularId, payload) {
    return isMockEnabled()
      ? mockEligibilityHandlers.updateCircularProfileRequirements(circularId, payload)
      : api.put(`/job-circulars/${circularId}/profile-requirements`, payload);
  },

  confirmRequirements(circularId, confirmedSkillIds) {
    return isMockEnabled()
      ? mockEligibilityHandlers.confirmRequirements(circularId, confirmedSkillIds)
      : api.post(`/job-circulars/${circularId}/confirm-requirements`, { confirmedSkillIds });
  },

  analyzeCircular(circularId) {
    return isMockEnabled()
      ? mockEligibilityHandlers.analyzeCircular(circularId)
      : api.post(`/job-circulars/${circularId}/analyze`);
  },

  getReports() {
    return isMockEnabled() ? mockEligibilityHandlers.getReports() : api.get('/reports');
  },

  flagReportItem(reportId, itemId, reason) {
    return isMockEnabled()
      ? mockEligibilityHandlers.flagItem(reportId, itemId, reason)
      : api.post(`/reports/${reportId}/items/${itemId}/flag`, { reason });
  }
};
