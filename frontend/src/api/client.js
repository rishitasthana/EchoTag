import axios from 'axios'

const api = axios.create({
  baseURL: '/api/v1',
  timeout: 600000, // 10 minutes
})

export const uploadAudio = async (file, onUploadProgress) => {
  const formData = new FormData()
  formData.append('file', file)
  const res = await api.post('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 0, // unlimited timeout for file uploads
    onUploadProgress,
  })
  return res.data
}

export const getStatus = async (jobId) => {
  const res = await api.get(`/status/${jobId}`)
  return res.data
}

export const getResults = async (jobId) => {
  const res = await api.get(`/results/${jobId}`)
  return res.data
}

export const getAudioUrl = (jobId) => `/api/v1/audio/${jobId}`

export const getExportUrl = (jobId, format) => `/api/v1/export/${jobId}/${format}`

export const updateChapters = async (jobId, chapters) => {
  const res = await api.put(`/chapters/${jobId}`, { chapters })
  return res.data
}

export const getRecentJobs = async () => {
  const res = await api.get('/jobs')
  return res.data
}

export default api
