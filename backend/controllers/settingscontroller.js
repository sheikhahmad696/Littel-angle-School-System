const db = require('../config/db');

exports.getSettings = async (req, res) => {
    try {
        let settings = {
            school_name: 'The Little Angel School System',
            school_start_time: '08:00:00',
            school_end_time: '14:00:00',
            late_threshold: '08:15:00',
            working_hours: 6.00,
            currency: 'PKR',
            email: 'info@littleangel.edu.pk',
            phone: '+92 51 1234567',
            address: 'Sector F-8/4, Islamabad, Pakistan'
        };

        if (db.data && db.data.settings) {
            settings = { ...settings, ...db.data.settings };
        }

        res.json({ success: true, data: settings });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.updateSettings = async (req, res) => {
    try {
        if (db.data) {
            db.data.settings = { ...(db.data.settings || {}), ...req.body };
            db.saveData();
        }
        res.json({ success: true, message: 'Settings updated successfully', data: req.body });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};
