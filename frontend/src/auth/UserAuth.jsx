import { useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { UserContext } from '../context/user.context'
import axios from '../config/axios'
import PropTypes from 'prop-types';
import LoadingScreen from '../components/LoadingScreen';

const UserAuth = ({ children }) => {

    const { user, setUser } = useContext(UserContext)
    const [ loading, setLoading ] = useState(!user)
    const navigate = useNavigate()

    useEffect(() => {
        // Authentication is cookie-backed by the HTTP-only session cookie.
        if (!user) {
            axios.get('/api/users/profile').then(res => {
                const responseData = res.data.data || res.data;
                setUser(responseData.user);
                setLoading(false);
            }).catch(() => {
                navigate('/login', { replace: true });
            });
        }
    }, [user, navigate, setUser]);

    if (loading) {
        // While loading, we can show a spinner or a blank screen.
        // This prevents the child components from rendering prematurely.
        return <LoadingScreen />;
    }

    return (
        <>
            {children}</>
    )
}

UserAuth.propTypes = {
    children: PropTypes.node.isRequired,
};

export default UserAuth