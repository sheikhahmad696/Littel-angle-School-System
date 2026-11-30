const StudentModel = require('../models/studentmodel');

const studentController = {
    async getAllStudents(req, res) {
        try {
            const page = parseInt(req.query.page) || 1;
            const limit = parseInt(req.query.limit) || 5;
            const filters = {
                class: req.query.class || '',
                status: req.query.status || '',
                search: req.query.search || ''
            };
            
            const result = await StudentModel.getAllStudents(page, limit, filters);
            
            res.json({
                success: true,
                data: result.students,
                pagination: {
                    currentPage: result.page,
                    totalPages: result.totalPages,
                    totalItems: result.total,
                    itemsPerPage: limit
                }
            });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async getStudent(req, res) {
        try {
            const { id } = req.params;
            const student = await StudentModel.getStudentById(id);
            
            if (!student) {
                return res.status(404).json({ success: false, message: 'Student not found' });
            }
            
            res.json({ success: true, data: student });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async createStudent(req, res) {
        try {
            const { name, class: className, roll_no, parent_name, contact } = req.body;
            
            if (!name || !className || !roll_no || !parent_name || !contact) {
                return res.status(400).json({ 
                    success: false, 
                    message: 'Please provide all required fields: name, class, roll_no, parent_name, contact' 
                });
            }
            
            const result = await StudentModel.createStudent(req.body);
            
            res.status(201).json({ 
                success: true, 
                message: 'Student created successfully',
                data: { student_id: result.student_id }
            });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async updateStudent(req, res) {
        try {
            const { id } = req.params;
            
            const student = await StudentModel.getStudentById(id);
            if (!student) {
                return res.status(404).json({ success: false, message: 'Student not found' });
            }
            
            const updated = await StudentModel.updateStudent(id, req.body);
            
            if (updated) {
                res.json({ success: true, message: 'Student updated successfully' });
            } else {
                res.status(400).json({ success: false, message: 'No changes made' });
            }
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async deleteStudent(req, res) {
        try {
            const { id } = req.params;
            
            const student = await StudentModel.getStudentById(id);
            if (!student) {
                return res.status(404).json({ success: false, message: 'Student not found' });
            }
            
            const deleted = await StudentModel.deleteStudent(id);
            
            if (deleted) {
                res.json({ success: true, message: 'Student deleted successfully' });
            } else {
                res.status(400).json({ success: false, message: 'Failed to delete student' });
            }
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async toggleStatus(req, res) {
        try {
            const { id } = req.params;
            
            const result = await StudentModel.toggleStatus(id);
            
            if (!result) {
                return res.status(404).json({ success: false, message: 'Student not found' });
            }
            
            res.json({ 
                success: true, 
                message: `Student status updated to ${result.newStatus}`,
                newStatus: result.newStatus
            });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async getStats(req, res) {
        try {
            const stats = await StudentModel.getStats();
            res.json({ success: true, data: stats });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async getRecentStudents(req, res) {
        try {
            const limit = parseInt(req.query.limit) || 5;
            const students = await StudentModel.getRecentStudents(limit);
            res.json({ success: true, data: students });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    },
    
    async getClasses(req, res) {
        try {
            const classes = await StudentModel.getClasses();
            res.json({ success: true, data: classes });
        } catch (error) {
            console.error(error);
            res.status(500).json({ success: false, message: 'Server error', error: error.message });
        }
    }
};

module.exports = studentController;