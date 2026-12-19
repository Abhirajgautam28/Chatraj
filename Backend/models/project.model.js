import mongoose from 'mongoose';
import { decodeFileTree } from '../utils/fileTree.js';

const projectSchema = new mongoose.Schema({
    name: {
        type: String,
        lowercase: true,
        required: true,
        trim: true,
        unique: [ true, 'Project name must be unique' ],
    },

    users: [
        {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'user'
        }
    ],
    fileTree: {
        type: Object,
        default: {}
    },
    category: {
        type: String,
        required: true
    },
    settings: {
        type: Object,
        default: {}
    }
})

// File names are stored with '.' escaped; always hand decoded names to API consumers.
const decodeTransform = (doc, ret) => {
    if (ret && ret.fileTree && typeof ret.fileTree === 'object') ret.fileTree = decodeFileTree(ret.fileTree);
    return ret;
};
projectSchema.set('toJSON', { transform: decodeTransform });
projectSchema.set('toObject', { transform: decodeTransform });

const Project = mongoose.model('project', projectSchema)

export default Project;