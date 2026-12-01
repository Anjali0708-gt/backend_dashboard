import express from "express";

import {
  getAvailableSlots,
  createAppointment,
  getAllAppointments,
} from "../Controllers/appointmentController.js";

const router = express.Router();

router.get("/", getAllAppointments);

router.get("/slots", getAvailableSlots);

router.post("/", createAppointment);

export default router;