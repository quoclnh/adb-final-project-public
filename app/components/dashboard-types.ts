export type Visit = {
  patientId?: number
  doctorId?: number
  id: number
  day: string
  time: string
  priority?: number
  doctor: string
  mode: string
  car: number | null
  patient?: string
  ended?: string
  status?: string
  stage?: string
  address?: string
  symptoms?: string
}

export type PatientOption = {
  patient_id: number
  full_name: string
}

export type DoctorOption = {
  doctor_id: number
  full_name: string
  specialty: string
  is_available: boolean
}

export type NearbyDoctorOption = {
  patient_id: number
  doctor_id: number
  full_name: string
  clinic_id: number
  clinic_name: string
  distance_km: number | null
}

export type PatrolCarOption = {
  patrol_car_id: number
  is_available: boolean
}

export type NearbyPatrolCarOption = {
  patient_id: number
  patrol_car_id: number
  distance_km: number | null
}
