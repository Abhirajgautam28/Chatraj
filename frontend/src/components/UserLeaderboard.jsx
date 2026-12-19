import React, { useState, useEffect } from 'react';
import axios from '../config/axios';
import Card from './Card';
import { logger } from '../utils/logger';
import { unwrap } from '../utils/api';

const UserLeaderboard = () => {
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        axios.get('/api/users/leaderboard')
            .then(res => {
                const payload = unwrap(res);
                if (payload && Array.isArray(payload.users)) {
                    setUsers(payload.users);
                }
                setLoading(false);
            })
            .catch(err => {
                logger.error(err);
                setLoading(false);
            });
    }, []);

    if (loading) {
        return <div className="text-center">Loading...</div>;
    }

    return (
        <Card className="bg-white dark:bg-card-dark-mode-gradient">
            <h3 className="mb-4 text-xl font-semibold text-gray-800 dark:text-white">User Leaderboard</h3>
            <ul className="space-y-4">
                {Array.isArray(users) && users.map((user, index) => (
                    <li key={`${user.firstName}-${user.lastName}-${index}`} className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                            <span className="text-lg font-bold text-gray-600 dark:text-gray-300">{index + 1}</span>
                            <div>
                                <p className="font-semibold text-gray-800 dark:text-white">{user.firstName} {user.lastName}</p>
                                <p className="text-sm text-gray-600 dark:text-gray-300">{user.projects === 1 ? '1 project' : `${user.projects || 0} projects`}</p>
                            </div>
                        </div>
                        <span className="text-lg font-bold text-blue-600 dark:text-blue-400">{user.projects || 0}</span>
                    </li>
                ))}
            </ul>
        </Card>
    );
};

export default UserLeaderboard;
